/**
 * SPEC: pi-plugin.md. The pi plugin: connects pi's events to the harness, and shows what the harness
 * answers. It decides nothing about the workflow itself.
 *
 * pi creates the plugin anew for every session it opens, so everything below belongs to one session.
 */

import {
	type ExtensionAPI,
	type ExtensionCommandContext,
	type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { getKeybindings } from "@earendil-works/pi-tui";
import { scopePaths, workflowDir } from "../artifacts/paths.ts";
import { advance } from "../harness/agent-event.ts";
import { badgeFor } from "../harness/badge.ts";
import { type FiredEvent, isPluginCommand, type PluginCommand } from "../harness/events.ts";
import { Harness, type Outcome } from "../harness/harness.ts";
import { processMemory } from "../harness/memory.ts";
import { mayWrite, type Mode, OWN_TOOLS, refuseCall, toolsFor, toolsWithoutWorkflow } from "../harness/permissions.ts";
import { selectorFor } from "../harness/selector.ts";
import { eachScope, newSession, type SessionState } from "../harness/session.ts";
import { type CommandWord, PROCEED, readCommand, TRIGGERS, WORKFLOW } from "../harness/triggers.ts";
import { stateLabel } from "../workflow/states.ts";
import { completed, editorHasKeyboard, hideBadge, installBadge, redrawBadge, rememberInput, showBadge } from "./badge.ts";
import { installConsoleFilter, settleConsoleFilter } from "./console-filter.ts";
import { PI_HOST } from "./host.ts";
import { legacySession, legacyTools } from "./legacy.ts";
import { carries, compactSinceReset, renderText, RESET_TYPE, resetEntries, SECTION_TYPE, sectionMessage, sinceReset, withoutSections, withSection } from "./section-delivery.ts";
import { sendText } from "./sending.ts";
import { type FileEntry, holdsSession, restore, SESSION_ENTRY, type SessionEntry, StoredState } from "./session-entry.ts";
import { registerTools } from "./tools.ts";
import { PROCEED_KEYS } from "./triggers.ts";

/** What pi gives an agent whose configuration nobody knows. */
const PI_DEFAULT_TOOLS = ["read", "bash", "edit", "write"];
const MESSAGE_TYPE = "workflow";
const HEADLESS_LINE =
	"workflow: off, because print and json mode cannot show a dialog. PI_WORKFLOW=1 turns it on.";
const HEADLESS_REFUSAL = "The workflow stays off in print and json mode for the whole session; PI_WORKFLOW=1 turns it on.";
/** How often the badge follows what other sessions do. */
const WATCH_MS = 2000;
/** What the human can type in `S7`, because repair and off work in every state. */
const OWN_COMMAND = /^\/(proceed|workflow)(\s|$)/;

export default function workflowPlugin(pi: ExtensionAPI): void {
	const memory = processMemory();
	/** Null until the session has started, and for the whole session in headless mode. */
	let harness: Harness | null = null;
	/** The tools the human configured, before the workflow governed any. */
	let configured: string[] = [];
	/** The open `S7` selector. */
	let selector: AbortController | null = null;
	let selectorOpened = 0;
	/** When pi last drew the editor, which an open selector hides. */
	let editorDrawn = 0;
	/** The message the key has sent, while it waits for its turn. */
	let sending: symbol | null = null;
	/** The state or mode the model read about in its last request. */
	let seen: Mode | null = null;
	/** What takes the place of the conversation at the end of the running pi turn. */
	let reset: string | null = null;
	/** pi has left this session; its `pi` and `ctx` throw from now on. */
	let closed = false;
	let watch: NodeJS.Timeout | undefined;

	installBadge();
	installConsoleFilter(process.cwd(), () => memory.off);

	/** The harness while the workflow governs this session. */
	const governing = () => (harness && !memory.off ? harness : null);

	// ---- Feedback -------------------------------------------------------------------------------

	/** Displayed in the transcript and part of the model context. In a running turn, the next request has it. */
	function say(line: string, startsTurn = false): void {
		pi.sendMessage({ customType: MESSAGE_TYPE, content: line, display: true }, { triggerTurn: startsTurn });
	}

	/** For the human only. */
	function notify(ctx: ExtensionContext, text: string, tone: "info" | "warning" | "error"): void {
		if (ctx.hasUI) ctx.ui.notify(text, tone);
		else console.error(`workflow: ${text}`);
	}

	/** Brings tools and badge in line with the state, before anything is said about it. */
	function apply(ctx: ExtensionContext): void {
		const active = pi.getActiveTools();
		const governs = governing();
		const tools = governs ? toolsFor(active, configured) : toolsWithoutWorkflow(active, configured);
		if (tools.length !== active.length || tools.some((tool) => !active.includes(tool))) pi.setActiveTools(tools);
		if (governs) {
			showBadge(ctx, () => badgeFor(governs.mode, governs.scope, governs.blocked), () => (editorDrawn = Date.now()));
		} else hideBadge();
		// Whatever changed, an open selector offers the choices from before.
		closeSelector();
	}

	/** Fires `harness: repair` when the harness finds something it cannot interpret. */
	function check(ctx: ExtensionContext): void {
		const message = governing()?.check();
		if (!message) return;
		apply(ctx);
		say(message);
	}

	/** Shows an outcome of a human event. Returns whether the event took effect. */
	function show(outcome: Exclude<Outcome, { kind: "travel" }>, ctx: ExtensionContext, startsTurn = true): boolean {
		if (outcome.kind !== "unchanged") {
			apply(ctx);
			say(outcome.message, outcome.kind === "accepted" && outcome.startsTurn && startsTurn);
		}
		if (outcome.kind === "unchanged") notify(ctx, `${outcome.reason} ${outcome.next}`.trim(), outcome.tone);
		if (outcome.kind === "repair") notify(ctx, `\`${outcome.event}\` changed nothing: ${outcome.cause}.`, "error");
		if (outcome.kind === "accepted" && outcome.note) notify(ctx, outcome.note, "warning");
		if (outcome.kind === "accepted") check(ctx);
		openSelector(ctx);
		return outcome.kind === "accepted";
	}

	// ---- Human events and plugin commands -------------------------------------------------------

	async function fire(event: FiredEvent | PluginCommand, ctx: ExtensionContext): Promise<void> {
		if (!harness) return notify(ctx, HEADLESS_REFUSAL, "error");
		const unlocked = memory.off ? pi.getActiveTools().filter((tool) => !OWN_TOOLS.includes(tool)) : null;
		const outcome = isPluginCommand(event) ? harness.command(event) : harness.fire(event);
		if (unlocked && outcome.kind === "accepted") {
			// While the workflow was off, the human may have chosen other tools.
			const changed = unlocked.length !== configured.length || unlocked.some((tool) => !configured.includes(tool));
			configured = unlocked;
			show(outcome, ctx);
			if (changed && harness.repair === null) harness.options.save(harness.current);
			return;
		}
		if (outcome.kind !== "travel") {
			show(outcome, ctx);
			return;
		}
		const { owner, scope } = outcome;
		memory.arrival = { sessionId: owner.sessionId, scope, id: owner.id };
		let trouble = "the switch to the other session was cancelled";
		try {
			await (ctx as ExtensionCommandContext).switchSession(owner.sessionPath);
		} catch (error) {
			trouble = `pi could not open the other session: ${error instanceof Error ? error.message : error}`;
		}
		if (closed) return; // The other session announces the arrival.
		memory.arrival = null;
		notify(ctx, `\`${event}\` changed nothing: ${trouble}.`, "error");
		openSelector(ctx);
	}

	/** The key: `/proceed`, and the text in the input follows as the human's message. */
	function proceedByKey(ctx: ExtensionContext): void {
		typed(ctx);
		if (!harness) return notify(ctx, HEADLESS_REFUSAL, "error");
		const text = ctx.ui.getEditorText();
		const outcome = harness.fire("human: proceed");
		if (outcome.kind === "travel") return;
		const sends = outcome.kind === "accepted" && harness.chat && text.trim() !== "";
		if (!show(outcome, ctx, !sends) || !sends) return;
		ctx.ui.setEditorText("");
		rememberInput(text);
		const message = Symbol();
		sending = message;
		sendText(pi, text, () => {
			if (sending === message) sending = null;
		});
	}

	function closeSelector(): void {
		selector?.abort();
		selector = null;
	}

	/**
	 * Every way to type something comes by here first. In the terminal, an open selector owns the input,
	 * so whoever can type has no selector in front of them: pi has dropped the dialog without an answer.
	 */
	function typed(ctx: ExtensionContext): void {
		if (ctx.mode === "tui") closeSelector();
	}

	/**
	 * pi runs its own commands, such as `/session`, without asking any extension. In `S7` the plugin
	 * therefore takes the key that submits, before pi sees it.
	 */
	function takeSubmit(data: string, ctx: ExtensionContext): { consume: true } | undefined {
		if (closed || (governing()?.chat ?? true) || !editorHasKeyboard()) return undefined;
		const keys = getKeybindings();
		const submits = keys.matches(data, "tui.input.submit");
		if (!submits && !keys.matches(data, "app.message.followUp")) return undefined;
		const typedText = ctx.ui.getEditorText().trim();
		const text = submits ? completed(typedText) : typedText;
		if (text === "" || OWN_COMMAND.test(text)) return undefined;
		typed(ctx);
		ctx.ui.setEditorText("");
		openSelector(ctx);
		return { consume: true };
	}

	/** The `S7` selector. It owns the input while it shows; a refused event opens it again. */
	function openSelector(ctx: ExtensionContext): void {
		const governs = governing();
		if (closed || !governs || governs.chat || selector || !ctx.hasUI) return;
		const mine = new AbortController();
		selector = mine;
		selectorOpened = Date.now();
		const { title, choices } = selectorFor(governs.scope);
		void ctx.ui
			.select(title, choices.map(({ label }) => label), { signal: mine.signal })
			.then((choice) => {
				if (selector === mine) selector = null;
				if (closed || mine.signal.aborted) return undefined;
				const chosen = choices.find(({ label }) => label === choice);
				return chosen && fire(chosen.event, ctx);
			})
			.catch((error) => {
				if (!closed) notify(ctx, `The selector failed: ${error instanceof Error ? error.message : error}`, "error");
			});
	}

	function registerCommand(name: "proceed" | "workflow", description: string, words: readonly CommandWord[]): void {
		pi.registerCommand(name, {
			description,
			getArgumentCompletions: (typed) => {
				const matches = words.filter(({ word }) => word && word.startsWith(typed.trim()));
				// An open list takes the first Enter. A word typed to its end needs no list.
				const complete = matches.some(({ word }) => word === typed.trim());
				return matches.length && !complete ? matches.map(({ word, description }) => ({ value: word, label: word, description })) : null;
			},
			handler: async (args, ctx) => {
				typed(ctx);
				const command = readCommand(name, args);
				if (command.kind === "fire") {
					await fire(command.event, ctx);
					// Without a dialog, pi ends as soon as the command returns, and with it the turn it started.
					if (!closed && !ctx.hasUI) await ctx.waitForIdle();
					return;
				}
				if (!harness) return notify(ctx, HEADLESS_REFUSAL, "error");
				if (memory.off) return notify(ctx, `The workflow is off in this pi instance. \`${TRIGGERS["workflow on"]}\` turns it back on.`, "error");
				if (command.kind === "report") {
					check(ctx);
					notify(ctx, harness.section(), "info");
					return openSelector(ctx);
				}
				notify(ctx, command.text, "error");
				openSelector(ctx);
			},
		});
	}

	registerCommand("proceed", "Move the workflow on", PROCEED);
	registerCommand("workflow", "Show the workflow's state, switch the scope, repair, or turn the workflow off and on", WORKFLOW);
	for (const key of PROCEED_KEYS) {
		pi.registerShortcut(key, { description: "Same as /proceed, and sends the text in the input", handler: proceedByKey });
	}

	// ---- Agent events ---------------------------------------------------------------------------

	registerTools(pi, {
		advance(state, ctx) {
			const { text, isError, message, reset: replacement } = advance(governing(), state);
			reset = replacement ?? reset;
			if (message) {
				apply(ctx);
				say(message);
			}
			return { text, isError };
		},
		report(ctx) {
			check(ctx);
			return governing()?.section() ?? "The workflow is off.";
		},
	});

	pi.on("tool_call", async (event, ctx) => {
		check(ctx);
		const governs = governing();
		if (!governs) return undefined;
		if (governs.mode === "repair" && seen !== "repair") {
			return { block: true, reason: "The session has entered repair mode since you read the workflow section. This call did not run. Agree with the human on the repair first." };
		}
		const input = event.input as Record<string, unknown>;
		const reason = refuseCall(governs.mode, event.toolName, input, governs.paths(), ctx.cwd);
		if (reason) return { block: true, reason };
		const tool = pi.getAllTools().find(({ name }) => name === event.toolName) ?? { name: event.toolName };
		if (!mayWrite(governs.mode, tool)) return undefined;
		return { block: true, reason: `${stateLabel(governs.place.state)}: ${event.toolName} is disabled here, because it is not declared read-only.` };
	});

	/** Another extension can start a turn without any typed input. In `S7` the agent does not act. */
	pi.on("agent_start", async (_event, ctx) => {
		sending = null;
		if (!(governing()?.chat ?? true)) ctx.abort();
	});

	// ---- The model context ----------------------------------------------------------------------

	for (const type of [SECTION_TYPE, RESET_TYPE]) pi.registerMessageRenderer(type, renderText);

	pi.on("before_agent_start", async (_event, ctx) => {
		check(ctx);
		const section = governing()?.section();
		if (!section || carries(ctx.sessionManager.buildSessionProjection().messages, section)) return undefined;
		return { message: sectionMessage(section) };
	});

	/** Between two requests of a run, the only place where pi lets a plugin edit the conversation. */
	pi.on("turn_end", async (event, ctx) => {
		const text = governing() ? reset : null;
		reset = null;
		const section = governing()?.section();
		const entries = [...event.entries];
		if (text !== null) entries.push(...resetEntries(event.context.contextEntries, (id) => ctx.sessionManager.getEntry(id) !== undefined, text));
		if (section && (text !== null || !carries(event.context.contextMessages, section))) {
			entries.push({ type: "custom_message", ...sectionMessage(section) });
		}
		return entries.length === event.entries.length ? undefined : { entries };
	});

	pi.on("context_with_system", async (event, ctx) => {
		check(ctx);
		seen = governing()?.mode ?? null;
		const section = governing()?.section();
		const cut = sinceReset(event.messages);
		const messages = cut ?? event.messages;
		// A compaction inside a run has taken the section away, or another session has changed something just now.
		const changed = !section ? withoutSections(messages) : carries(messages, section) ? undefined : withSection(messages, section);
		const sent = changed ?? cut;
		return sent && { messages: sent };
	});

	pi.on("session_before_compact", async (event) => compactSinceReset(event.preparation));

	// ---- Typed input ----------------------------------------------------------------------------

	pi.on("input", async (_event, ctx) => {
		typed(ctx);
		check(ctx);
		if (governing()?.chat ?? true) return undefined;
		if (!ctx.hasUI) notify(ctx, `${stateLabel("S7")} routes no chat, and its selector needs a dialog.`, "error");
		openSelector(ctx);
		return { action: "handled" };
	});

	/** A shell command the human types with `!` is typed input as well. */
	pi.on("user_bash", async (_event, ctx) => {
		typed(ctx);
		if (governing()?.chat ?? true) return undefined;
		notify(ctx, `${stateLabel("S7")} takes no input. The command did not run.`, "warning");
		openSelector(ctx);
		return { result: { output: "", exitCode: 1, cancelled: true, truncated: false } };
	});

	// ---- The session ----------------------------------------------------------------------------

	pi.on("session_start", async (event, ctx) => {
		const reloaded = event.reason === "reload";
		if (reloaded) {
			memory.off = false;
			memory.repair.clear();
		}
		const sessionId = ctx.sessionManager.getSessionId();
		const entries = ctx.sessionManager.getEntries() as FileEntry[];
		const restored = restore(entries, sessionId);
		const active = pi.getActiveTools();
		const ownActive = active.some((tool) => OWN_TOOLS.includes(tool));
		// pi brings back the tools a resumed session had last. In a governed one, those are the workflow's.
		const governedBefore = ownActive && entries.some(({ type }) => type === "message");
		const known = restored.tools ?? legacyTools(entries);
		if (reloaded && !ownActive) configured = active; // Handed back for this: see `session_shutdown`.
		else if (known) configured = known;
		else configured = governedBefore ? PI_DEFAULT_TOOLS : active.filter((tool) => !OWN_TOOLS.includes(tool));

		const headless = (ctx.mode === "print" || ctx.mode === "json") && process.env.PI_WORKFLOW !== "1";
		settleConsoleFilter(!headless && !memory.off);
		if (headless) {
			console.error(HEADLESS_LINE);
			if (governedBefore) apply(ctx);
			return;
		}

		const storeDir = workflowDir();
		const save = (session: SessionState) => {
			pi.appendEntry<SessionEntry>(SESSION_ENTRY, { sessionId, ...session, tools: configured });
		};
		const stored = eachScope((scope) => scopePaths(ctx.cwd, storeDir, scope).stored);
		const forked = Boolean(ctx.sessionManager.getHeader()?.parentSession);
		const old = restored.tools ? null : legacySession(entries, sessionId, stored, forked);
		const sessionPath = ctx.sessionManager.getSessionFile() ?? "";
		const onDisk = new StoredState(sessionPath, sessionId);
		// After `/reload`, pi still has the entries it read when it started. The file may be further on.
		const session = onDisk.look() ?? restored.session ?? old ?? newSession();
		let { problem } = restored;
		if (!problem && (!restored.session || reloaded)) {
			try {
				save(session);
			} catch (error) {
				problem = `the session's state could not be stored: ${error instanceof Error ? error.message : error}`;
			}
		}
		harness = new Harness({
			cwd: ctx.cwd,
			storeDir,
			sessionId,
			sessionPath,
			session,
			memory,
			triggers: TRIGGERS,
			host: PI_HOST,
			save,
			stored: () => onDisk.look(),
			canOpen: (owner) => holdsSession(owner.sessionPath, owner.sessionId),
			turnRuns: () => sending !== null || !ctx.isIdle(),
			// pi has no background tasks and no subagents: its shell tools hold the turn until they return.
			backgroundWork: () => false,
			problem,
		});

		const trouble = harness.check();
		const news = harness.arrive() ?? trouble;
		apply(ctx);
		if (news) say(news);
		// pi finishes `/reload` by showing the editor, over anything that is open by then.
		setTimeout(() => openSelector(ctx), 0);

		const tools = pi.getAllTools().map(({ name }) => name);
		const missing = OWN_TOOLS.filter((tool) => !tools.includes(tool));
		if (missing.length > 0) {
			notify(ctx, `pi was started with a list of tools that leaves out ${missing.join(", ")}. Without them the agent cannot follow the workflow.`, "warning");
		}

		if (ctx.mode === "tui") {
			ctx.ui.onTerminalInput((data) => takeSubmit(data, ctx));
			watch = setInterval(() => {
				check(ctx);
				redrawBadge();
				// Another extension can delay the end of `/reload`, and pi then hides a selector that is open.
				if (selector && editorDrawn > selectorOpened) {
					closeSelector();
					openSelector(ctx);
				}
			}, WATCH_MS);
			watch.unref();
		}
	});

	/** `/tree` brings back the tools of the place in the conversation it goes to. */
	pi.on("session_tree", async (_event, ctx) => {
		apply(ctx);
		check(ctx);
		openSelector(ctx);
	});

	pi.on("session_shutdown", async (event) => {
		clearInterval(watch);
		closed = true;
		hideBadge();
		// pi adds newly configured tools to the active ones, so those have to be the human's own again.
		if (event.reason === "reload" && harness) pi.setActiveTools(toolsWithoutWorkflow(pi.getActiveTools(), configured));
	});
}
