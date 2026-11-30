/**
 * Workflow plugin for pi: enforces the state machine in README.md.
 *
 * Nothing in here decides behaviour on its own — decisions live in `machine.ts`,
 * cross-session bookkeeping in `iteration-record.ts`, and both are covered by tests.
 */

import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, resolve as resolvePath } from "node:path";
import type {
	AgentToolResult,
	ExtensionAPI,
	ExtensionCommandContext,
	ExtensionContext,
	ExtensionToolContext,
	ToolCallEventResult,
	ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import type { EditorTheme, TUI } from "@earendil-works/pi-tui";
import {
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
	formatSize,
	truncateTail,
} from "@earendil-works/pi-coding-agent";
import type {
	ContextWithSystemEvent,
	KeybindingsManager,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
	recordConflict,
	consumeClosed,
	consumeFocus,
	markClosed,
	markFocus,
	readIterationRecord,
	readRecordFile,
	clearIterationRecord,
	updateIterationRecord,
	takeIterationRecord,
	type IterationRecord,
} from "./iteration-record.ts";
import { recordPathFor, tracePathFor } from "./iteration-record.ts";
import { WorkflowEditor } from "./editor.ts";
import {
	clearScratch,
	markPlan,
	nextIterationId,
	planFileIterationId,
	startIteration,
} from "./artifacts.ts";
import { silenceForeignContextWarnings } from "./quiet.ts";
import {
	DEFAULT_SCOPE,
	SCOPES,
	archiveDirOf,
	editableInScope,
	isScope,
	planFileOf,
	rootOf,
	specsDirOf,
	templateFileOf,
	type Scope,
} from "./scope.ts";
import {
	ADVANCE_TOOL,
	advanceToolDocs,
	BLOCKABLE_STATES,
	EDIT_TOOLS,
	GATED_SHELL_TOOL,
	ITERATION_STATES,
	QUICK_PASS_STATES,
	READ_TOOLS,
	REPAIR_STATE,
	SHELL_TOOLS,
	STATE_TOOL,
	canOwnIteration,
	chatEffect,
	endsIteration,
	isState,
	handoverFor,
	label,
	labelColor,
	noticeFor,
	parseCommandArg,
	policy,
	resolve,
	resolveAdvance,
	shortId,
	statePrompt,
	switchLine,
	type State,
} from "./machine.ts";

const WORKFLOW_DIR = "workflow";
const STATE_ENTRY = "workflow-state";
/** The user's tool set before this plugin first governed the session. */
const BASELINE_ENTRY = "workflow-tools";
/** A state change the agent was not present for, delivered as a custom message. */
const CHANGE_ENTRY = "workflow-state-change";
const STATUS_KEY = "workflow";
/** Headless runs are ungated unless this is `1` (see `session_start`). */
const HEADLESS_ENV = "PI_WORKFLOW";
const CLOSED_NOTICE =
	"This session's workflow was closed by another session. It is back in IDLE; its old state is not reused.";
/**
 * The keys that send `/proceed` with whatever the editor holds. `super` only arrives if the
 * terminal reports the modifier separately (the Kitty keyboard protocol), so the second is the
 * fallback that needs nothing special. Both are registered, because a key that cannot be
 * delivered is a claim to test, not to assume.
 */
const PROCEED_KEYS = ["super+p", "ctrl+alt+p"] as const;
const PROCEED_KEY_DESCRIPTION = "Advance the workflow state with the text in the editor (same as /proceed)";

/**
 * pi defines `powershell` as a built-in tool on every platform, even though it is
 * inactive by default (pi's default tool set is `read`, `bash`, `edit`, `write`).
 * This project never uses it and on macOS it can only fail, so the workflow keeps it
 * off in every state and refuses a call to it. Deliberate workaround: remove this
 * constant and its two uses to make the tool available again.
 */
const POWERSHELL_TOOL = "powershell";
/** Tools the plugin adds; they are never part of the user's configuration. */
const INVENTED_TOOLS: readonly string[] = [GATED_SHELL_TOOL, ADVANCE_TOOL, STATE_TOOL];
/**
 * Everything the plugin decides about, invented or borrowed. The read-only trio can be the
 * human's own, so it is stripped from the live set (it must not leak from a state that lent
 * it into one that does not), but its presence proves nothing about who is governing.
 */
const PLUGIN_TOOLS: readonly string[] = [...READ_TOOLS, ...INVENTED_TOOLS];
/** Tools the plugin decides about; everything else stays exactly as configured. */
const MANAGED_TOOLS: readonly string[] = [
	...EDIT_TOOLS,
	...READ_TOOLS,
	...SHELL_TOOLS,
	POWERSHELL_TOOL,
	...INVENTED_TOOLS,
];

type SwitchCapableContext = ExtensionContext & {
	switchSession?: (sessionPath: string) => Promise<{ cancelled: boolean }>;
};

export default function workflowExtension(pi: ExtensionAPI): void {
	// Runs before session_start loads context files, so pi's warning about the
	// unreadable parent AGENTS.md never reaches the live TUI.
	silenceForeignContextWarnings(process.cwd());

	/** One state per scope; `current` says which scope this session is acting in. */
	const states: Record<Scope, State> = { project: "IDLE", workflow: "IDLE" };
	let current: Scope = DEFAULT_SCOPE;
	/** Memory-only: cleared by restarting pi. */
	let repair = false;
	/** Why repair mode was entered, for the notices that follow. */
	let repairCause: string | null = null;
	/** Kill switch: `/workflow disable`. Never persisted, so a restart re-enables it. */
	let enabled = true;
	const blockedBy: Record<Scope, IterationRecord | null> = { project: null, workflow: null };
	/** No iteration record of our own: the pass we are in is a quick pass, and the badge says so. */
	const quickPass: Record<Scope, boolean> = { project: false, workflow: false };
	/** Memory-only: this session owned an iteration since it started, so its loss can be named. */
	const heldIteration: Record<Scope, boolean> = { project: false, workflow: false };
	const lostIterationNoticed: Record<Scope, boolean> = { project: false, workflow: false };
	/** The user's tool set, captured the first time this session was seen and persisted. */
	let baseTools: string[] = [];
	/** The live TUI, so a state change can repaint the badge on the editor border. */
	let editorTui: { requestRender(): void } | null = null;
	/** One stderr line per process, however often a headless start fires. */
	let headlessNoticeShown = false;

	// ------------------------------------------------------------------
	// helpers
	// ------------------------------------------------------------------

	/** The state of the current scope. Every scope keeps its own. */
	function state(): State {
		return states[current];
	}

	function recordPath(ctx: ExtensionContext, scope: Scope): string {
		return recordPathFor(ctx.sessionManager.getSessionDir(), scope);
	}

	/**
	 * One line per model request: the state, the scope, the prompt section, the tools we
	 * asked for and whether we patched the request. It never reaches the model — it is a
	 * log for working out afterwards which requests lost the provider's cache.
	 */
	function traceRequest(ctx: ExtensionContext, section: string, patched: boolean, messages: number): void {
		try {
			const file = tracePathFor(ctx.sessionManager.getSessionDir());
			mkdirSync(dirname(file), { recursive: true });
			const line = {
				at: Date.now(),
				state: state(),
				scope: current,
				repair,
				patched,
				messages,
				section: createHash("sha1").update(section).digest("hex").slice(0, 12),
				sectionLength: section.length,
				tools: pi.getActiveTools(),
			};
			appendFileSync(file, `${JSON.stringify(line)}\n`);
		} catch {
			// A trace line is never worth failing a model request for.
		}
	}

	function sessionPath(ctx: ExtensionContext): string {
		return ctx.sessionManager.getSessionFile() ?? "";
	}

	/**
	 * Record one scope's state. `current` rides along on every entry, including one
	 * written for the other scope, so restoring never mistakes "the last state written"
	 * for "the scope that was current".
	 */
	function persist(ctx: ExtensionContext, scope: Scope = current): void {
		pi.appendEntry(STATE_ENTRY, {
			scope,
			state: states[scope],
			current,
			at: new Date().toISOString(),
		});
	}

	function promptContext(ctx: ExtensionContext) {
		const record = enabled ? readIterationRecord(recordPath(ctx, current)) : null;
		const mine = record && record.sessionId === ctx.sessionManager.getSessionId() ? record : null;
		const other = SCOPES.find((scope) => scope !== current);
		let otherScope: { scope: Scope; state: State; iteration: number | null } | null = null;
		if (other) {
			const otherRecord = enabled ? readIterationRecord(recordPath(ctx, other)) : null;
			otherScope = {
				scope: other,
				state: states[other],
				iteration: otherRecord && otherRecord.sessionId === ctx.sessionManager.getSessionId()
					? otherRecord.iterationId
					: null,
			};
		}
		const blocked = blockedBy[current];
		return {
			blockedBy: blocked ? { state: blocked.state, sessionId: blocked.sessionId } : null,
			repair,
			scope: repair ? null : current,
			scopeRoot: rootOf(ctx.cwd, current),
			specsDir: `${specsDirOf(ctx.cwd, current)}/`,
			planFile: planFileOf(ctx.cwd, current),
			workflowDir: `${resolvePath(ctx.cwd, WORKFLOW_DIR)}/`,
			otherScope: repair ? null : otherScope,
			iteration: mine ? mine.iterationId : null,
		};
	}

	/** Absolute path of a scope's `PLAN.md`. */
	function planPath(ctx: ExtensionContext, scope: Scope): string {
		return planFileOf(ctx.cwd, scope);
	}

	/** Absolute path of the empty-plan template the plugin writes from (unscoped). */
	function templatePath(ctx: ExtensionContext): string {
		return templateFileOf(ctx.cwd);
	}

	/**
	 * The badge lives on the editor's bottom border (see editor.ts).
	 * We never call setStatus(): that would add a third footer line shared with other plugins.
	 */
	function syncLabel(ctx: ExtensionContext): void {
		ctx.ui.setStatus(STATUS_KEY, undefined);
		editorTui?.requestRender();
	}

	function badgeSource() {
		return {
			text: () => (enabled ? label(state(), { repair, quickPass: quickPass[current], scope: current }) : ""),
			color: () => labelColor(state(), { blocked: Boolean(blockedBy[current]), repair }),
			visible: () => enabled,
		};
	}

	/** Our editor factory, kept by identity so removeBadge() never removes someone else's. */
	type BadgeFactory = (tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager) => WorkflowEditor;
	let badgeFactory: BadgeFactory | undefined;

	function installBadge(ctx: ExtensionContext): void {
		if (ctx.mode !== "tui") return;
		const factory: BadgeFactory = (tui, theme, keybindings) => {
			editorTui = tui;
			return new WorkflowEditor(tui, theme, keybindings, ctx.ui.theme, badgeSource());
		};
		badgeFactory = factory;
		ctx.ui.setEditorComponent(factory);
	}

	/** Only remove our own editor: another extension's editor must survive. */
	function removeBadge(ctx: ExtensionContext): void {
		if (ctx.mode !== "tui") return;
		const current = ctx.ui.getEditorComponent() as unknown;
		if (badgeFactory && current === badgeFactory) {
			ctx.ui.setEditorComponent(undefined);
		}
		badgeFactory = undefined;
		editorTui = null;
	}

	/**
	 * Recompute who is blocking this session in one scope. Called on entry, on
	 * transitions and before every run, so the label and the prompt never disagree with
	 * the file. The state it tests is that scope's own.
	 */
	function refreshBlocked(ctx: ExtensionContext, scope: Scope = current): void {
		if (repair) {
			blockedBy[scope] = null;
			quickPass[scope] = false;
			return;
		}
		const me = ctx.sessionManager.getSessionId();
		const record = readIterationRecord(recordPath(ctx, scope));
		const mine = record !== null && record.sessionId === me;
		// No record of ours means no iteration of ours — a quick pass, even when another
		// session holds the iteration (a quick pass runs beside one by design).
		quickPass[scope] = !mine;
		blockedBy[scope] = record && !mine && BLOCKABLE_STATES.includes(states[scope]) ? record : null;
	}

	function refreshAllBlocked(ctx: ExtensionContext): void {
		for (const scope of SCOPES) refreshBlocked(ctx, scope);
	}

	function syncTools(ctx: ExtensionContext): void {
		const effective = repair ? REPAIR_STATE : state();
		const p = policy(effective);
		// Start from the user's configuration and from whatever is active now, so tools
		// that appeared after session_start (an MCP server, `/tools`) survive a transition.
		const next = new Set([...baseTools, ...configuredTools()]);
		for (const tool of MANAGED_TOOLS) next.delete(tool);

		// Repair mode is the failsafe: it must work precisely when the tool set is what broke,
		// so it does not ask the baseline whether editing and the shell exist. A normal state
		// still never invents a tool the user's configuration does not have.
		if (p.edit !== "none") {
			for (const tool of EDIT_TOOLS) if (repair || baseTools.includes(tool)) next.add(tool);
		}
		if (p.shell === "free") {
			for (const tool of SHELL_TOOLS) if (repair || baseTools.includes(tool)) next.add(tool);
			// The shell covers searching; keep the read-only trio only if it was configured.
			for (const tool of READ_TOOLS) if (baseTools.includes(tool)) next.add(tool);
		} else {
			next.add(GATED_SHELL_TOOL);
			// Reading is allowed here, so searching is too: without these, every `ls` or `rg`
			// would be one approval dialog, and `read` alone cannot find anything.
			for (const tool of READ_TOOLS) next.add(tool);
		}
		if (p.advance) next.add(ADVANCE_TOOL);
		// Always available: it is how the agent checks itself when anything looks off.
		next.add(STATE_TOOL);

		pi.setActiveTools([...next]);
	}

	/**
	 * Everything active now, minus the tools the plugin decides about. Only the active
	 * set: `getAllTools()` also lists registered definitions that are inactive by default
	 * (`powershell`, `codemode`, `tool_search`, …), and switching those on would override
	 * the human's tool configuration. A tool that appears later — an MCP server, `/tools` —
	 * arrives active, so it is still picked up here.
	 */
	function configuredTools(): string[] {
		return [...new Set(pi.getActiveTools())].filter((tool) => !PLUGIN_TOOLS.includes(tool));
	}

	/**
	 * The baseline the plugin may never adopt from the live set after it has governed once:
	 * a reload or restart restores the set the plugin itself left behind, so capturing that
	 * would permanently lose `edit`/`write`/`bash`. Captured before anything is governed,
	 * written to the session record and reused on every later start. A session already
	 * governed on first sighting has no pre-governance set to recover, so it records
	 * nothing (see below) instead of enshrining the degraded set.
	 */
	function toolBaseline(ctx: ExtensionContext): string[] {
		const entries = ctx.sessionManager.getEntries();
		for (let index = entries.length - 1; index >= 0; index -= 1) {
			const entry = entries[index];
			if (!entry || entry.type !== "custom" || entry.customType !== BASELINE_ENTRY) continue;
			const tools = (entry as { data?: { tools?: unknown } }).data?.tools;
			if (!Array.isArray(tools)) continue;
			return [...new Set(tools.filter((tool): tool is string => typeof tool === "string"))].filter(
				(tool) => !INVENTED_TOOLS.includes(tool),
			);
		}
		// Strip what the plugin invented, but keep a read-only tool the human configured: pi
		// leaves `grep`, `find` and `ls` off by default, so one being active says nothing
		// about who put it there.
		const captured = [...new Set(pi.getActiveTools())].filter((tool) => !INVENTED_TOOLS.includes(tool));
		// A session first seen while the plugin already governs it has no pre-governance set to
		// recover — for example one created before this baseline existed, or one resumed after
		// a repair session lent it tools. A tool only this plugin can have is the proof, and the
		// live set then says nothing about the human's: the baseline is *unknown*, not the
		// governed set. Unknown withholds tools and never grants them, so nothing the plugin
		// lends itself can become the human's. A later start, after they restored their tools,
		// captures the real set. (The entry is not written either: a repair session's loan must
		// not be recorded.)
		if (pi.getActiveTools().some((tool) => INVENTED_TOOLS.includes(tool))) return [];
		pi.appendEntry(BASELINE_ENTRY, { tools: captured });
		return captured;
	}

	type TranscriptMessage = ContextWithSystemEvent["messages"][number];

	/**
	 * A system message this plugin added mid-conversation: no content, no tools, and
	 * the `workflow` section on its own. A prompt patch from pi that carries several
	 * sections is left alone.
	 */
	function isStatePatch(message: unknown): boolean {
		const candidate = message as {
			role?: unknown;
			content?: unknown;
			sections?: Record<string, string | null>;
			toolsAdded?: unknown;
			toolsRemoved?: unknown;
		};
		if (candidate.role !== "system" || candidate.content !== "" || !candidate.sections) {
			return false;
		}
		if (candidate.toolsAdded !== undefined || candidate.toolsRemoved !== undefined) return false;
		const keys = Object.keys(candidate.sections);
		return keys.length === 1 && keys[0] === "workflow";
	}

	/** The section the model would actually read: the last one carried by any message. */
	function carriedSection(messages: readonly TranscriptMessage[]): string | undefined {
		for (let index = messages.length - 1; index >= 0; index -= 1) {
			const carried = (messages[index] as { sections?: Record<string, string | null> }).sections;
			const section = carried?.workflow;
			if (typeof section === "string") return section;
		}
		return undefined;
	}

	/**
	 * Keep the leading system message and everything else; replace only our own patch.
	 * Returns `undefined` when the model would already read the current section, so an
	 * unchanged state adds nothing to the request.
	 */
	function reassertStateSection(
		messages: readonly TranscriptMessage[],
		section: string,
	): { messages: TranscriptMessage[] } | undefined {
		// Never invent a leading system message: index 0 carries pi's prompt and tools.
		if (messages.length === 0) return undefined;
		if (carriedSection(messages) === section) return undefined;
		const kept = messages.filter((message, index) => index === 0 || !isStatePatch(message));
		const patch = {
			role: "system",
			content: "",
			sections: { workflow: section },
			timestamp: Date.now(),
		} as unknown as TranscriptMessage;
		return { messages: [...kept, patch] };
	}

	function applyState(ctx: ExtensionContext, next: State, options?: { persist?: boolean; scope?: Scope }): void {
		const scope = options?.scope ?? current;
		states[scope] = next;

		if (options?.persist !== false) persist(ctx, scope);

		// The iteration record exists only while an iteration is open, so it is cleared only where an iteration ends.
		// Every other move inside S1–S6 keeps it and records the new state.
		const record = readIterationRecord(recordPath(ctx, scope));
		const mine = record !== null && record.sessionId === ctx.sessionManager.getSessionId();

		// Reaching S7 is how a completed iteration ends: one status line, then
		// the iteration record goes. The plan itself stays until the next iteration archives it — and
		// only the plan of this iteration is marked, never one a quick pass left over.
		if (next === "S7") {
			markPlan(planPath(ctx, scope), templatePath(ctx), "completed", mine ? record.iterationId : null);
			// A completed iteration takes its workbench with it; a paused one keeps it.
			clearScratch(rootOf(ctx.cwd, scope));
		}

		if (mine) {
			if (endsIteration(next)) clearIterationRecord(recordPath(ctx, scope), ctx.sessionManager.getSessionId());
			else updateIterationRecord(recordPath(ctx, scope), ctx.sessionManager.getSessionId(), next);
		}
		// An iteration record can only be lost while an iteration is open; either way, an ending means
		// there is nothing left to miss.
		if (endsIteration(next)) {
			heldIteration[scope] = false;
			lostIterationNoticed[scope] = false;
		}

		refreshBlocked(ctx, scope);
		// A scope that is not current changes nothing the human sees right now; its badge
		// and prompt are rebuilt when it becomes current again.
		if (scope !== current) return;
		syncTools(ctx);
		syncLabel(ctx);

		if (state() === "S7") void openSelector(ctx);
	}

	function enterRepair(ctx: ExtensionContext, cause?: string): void {
		if (!repair) {
			repair = true;
			if (cause) repairCause = cause;
			ctx.ui.notify(
				`Workflow repair mode: ${repairCause ?? "the iteration record and the sessions disagree"}. This session is locked to S8 (REPAIR). Fix the plugin, then restart pi. If it comes back, delete ${recordPath(ctx, current)} or run /workflow disable.`,
				"error",
			);
		}
		repair = true;
		for (const scope of SCOPES) {
			blockedBy[scope] = null;
			quickPass[scope] = false;
		}
		syncTools(ctx);
		syncLabel(ctx);
	}

	/**
	 * A tombstone means another session closed this one backstage. `session_start`
	 * reads it, but a turn already in flight never reaches that point: it would keep
	 * writing under an iteration record it lost, and the record check would then send it to
	 * REPAIR instead of the IDLE the spec promises. So check it wherever the plugin
	 * is about to act on the state, and in `tool_call` before a tool runs.
	 *
	 * `closed` lives in the scope's own record file, so a close in one scope resets only
	 * that scope here; the other keeps running.
	 */
	function syncClosed(ctx: ExtensionContext): void {
		if (!enabled) return;
		for (const scope of SCOPES) {
			if (!consumeClosed(recordPath(ctx, scope), ctx.sessionManager.getSessionId())) continue;
			applyState(ctx, "IDLE", { scope });
			ctx.ui.notify(`${CLOSED_NOTICE} (${scope} scope)`, "warning");
		}
	}

	/**
	 * Detect what the plugin cannot explain, at any point and per scope: a record that
	 * contradicts this session (repair), an iteration that is certain in `S2`/`S3` but has
	 * no record (re-create), or a record this session held and lost where nothing on disk
	 * proves it (say so once).
	 */
	function checkConsistency(ctx: ExtensionContext): void {
		if (!enabled || repair) return;
		syncClosed(ctx);
		for (const scope of SCOPES) {
			checkScopeConsistency(ctx, scope);
			if (repair) return;
		}
	}

	function checkScopeConsistency(ctx: ExtensionContext, scope: Scope): void {
		const me = ctx.sessionManager.getSessionId();
		const record = readIterationRecord(recordPath(ctx, scope));

		if (record && record.sessionId === me) {
			heldIteration[scope] = true;
			lostIterationNoticed[scope] = false;
		}
		if (recordConflict(record, me, states[scope])) {
			enterRepair(ctx, `${scope} scope: the iteration record and the session disagree`);
			return;
		}
		if (record) return;

		if (ITERATION_STATES.includes(states[scope])) {
			recreateIterationRecord(ctx, scope);
			return;
		}
		// A record may be held in `S1`, `S4`–`S6` without the state proving it — `S2`/`S3`
		// re-create it instead — so a loss there is real but invisible on disk and is named
		// once. `QUICK_PASS_STATES` is deliberately not the test here: it also decides
		// whether `/proceed n` has a quick pass to abandon, and `S1` has none.
		if (
			heldIteration[scope] &&
			!lostIterationNoticed[scope] &&
			canOwnIteration(states[scope]) &&
			!ITERATION_STATES.includes(states[scope])
		) {
			lostIterationNoticed[scope] = true;
			const tail =
				states[scope] === "S1"
					? "The next /proceed starts a new iteration; the plan on disk stays unmarked until that one archives it."
					: "It continues as a quick pass: S3 is no longer reachable and its plan will not be marked. The next iteration archives it, unmarked.";
			ctx.ui.notify(
				`The workflow iteration record of the ${scope} scope is gone, so this session is no longer inside an iteration there. ${tail}`,
				"warning",
			);
		}
	}

	/**
	 * An iteration that is certain in `S2`/`S3` without a record recovers its id from
	 * the plan on disk; only a planless `S2`/`S3` allocates a fresh one. Nothing on
	 * disk moves: a plan that is already there belongs to this session.
	 */
	function recreateIterationRecord(ctx: ExtensionContext, scope: Scope = current): void {
		const path = recordPath(ctx, scope);
		const planId = planFileIterationId(planPath(ctx, scope));
		const next =
			planId ??
			nextIterationId(archiveDirOf(ctx.cwd, scope), readRecordFile(path).lastIterationId);
		const attempt = takeIterationRecord(
			path,
			ctx.sessionManager.getSessionId(),
			sessionPath(ctx),
			states[scope],
			next,
		);
		if (!attempt.ok) {
			enterRepair(ctx, "the iteration record could not be re-created");
			return;
		}
		heldIteration[scope] = true;
	}

	/** Move that may start an iteration. Returns false when another session owns the iteration. */
	async function guardedMove(ctx: ExtensionContext, to: State): Promise<boolean> {
		if (to === "S2") {
			// Starting an iteration is one transaction: archive the last plan, write the
			// template, allocate the id and write the iteration record. A rework round
			// trip arrives here too and only refreshes the state, because the iteration
			// is already ours.
			const attempt = startIteration({
				recordFile: recordPath(ctx, current),
				planFile: planPath(ctx, current),
				templateFile: templatePath(ctx),
				archiveDir: archiveDirOf(ctx.cwd, current),
				sessionId: ctx.sessionManager.getSessionId(),
				sessionPath: sessionPath(ctx),
				state: to,
			});
			if (!attempt.ok) {
				if (attempt.reason === "held") {
					refreshBlocked(ctx, current);
					syncLabel(ctx);
					await reportBlocked(ctx, attempt.holder, to);
					return false;
				}
				enterRepair(
					ctx,
					`${attempt.message} (${attempt.path}), so the iteration could not start in the ${current} scope`,
				);
				return false;
			}
		}

		applyState(ctx, to);
		return true;
	}

	async function reportBlocked(ctx: ExtensionContext, holder: IterationRecord, to: State): Promise<void> {
		const who = `session ${shortId(holder.sessionId)} (${holder.state}, iteration ${holder.iterationId}) in the ${current} scope`;

		if (holder.state === "S6" && ctx.hasUI) {
			const choice = await ctx.ui.select(
				`Another session is in S6 and holds the ${current} scope: ${who}.\nApproving would put this session in ${to}.`,
				["Switch to it", "Close it and continue"],
			);
			if (choice === "Switch to it") {
				await switchToHolder(ctx, holder);
				return;
			}
			if (choice === "Close it and continue") {
				markClosed(recordPath(ctx, current), holder.sessionId);
				// The iteration ended with that session: entering S2 archives its plan.
				await guardedMove(ctx, to);
				return;
			}
			return;
		}

		ctx.ui.notify(
			`Blocked: ${who} holds the workflow. /proceed s switches to it; it must end its iteration, or be closed from S6, before a new one can start.`,
			"error",
		);
	}

	/** Returns whether the switch actually happened, so a focus mark can be undone. */
	async function switchToSession(ctx: SwitchCapableContext, holder: IterationRecord): Promise<boolean> {
		if (typeof ctx.switchSession !== "function") {
			ctx.ui.notify(
				`Switching needs a session-capable context. Session ${shortId(holder.sessionId)} holds the workflow in ${holder.state}.`,
				"error",
			);
			return false;
		}
		if (!holder.sessionPath) {
			ctx.ui.notify(
				`Session ${shortId(holder.sessionId)} has no session file recorded in the iteration record.`,
				"error",
			);
			return false;
		}
		const result = await ctx.switchSession(holder.sessionPath);
		if (result.cancelled) {
			ctx.ui.notify("Switch cancelled.", "info");
			return false;
		}
		return true;
	}

	/**
	 * Switch to the session holding this scope's iteration, leaving the intent that this
	 * scope should be current there. The intent cannot touch that session's state, so it
	 * is written where it will be read — and dropped again if the switch does not happen.
	 */
	async function switchToHolder(ctx: SwitchCapableContext, holder: IterationRecord): Promise<void> {
		const file = recordPath(ctx, current);
		markFocus(file, holder.sessionId);
		if (await switchToSession(ctx, holder)) return;
		consumeFocus(file, holder.sessionId);
	}

	async function openSelector(ctx: ExtensionContext): Promise<void> {
		if (repair) {
			ctx.ui.notify("Repair mode: fix the plugin and restart pi.", "error");
			return;
		}
		if (!ctx.hasUI) {
			ctx.ui.notify(
				"S7 needs a dialog to continue; this mode cannot show one. Restart in the TUI.",
				"error",
			);
			return;
		}
		ctx.ui.notify("S7: reflect on this iteration — what worked, what should change?", "info");
		const choice = await ctx.ui.select("S7 Feedback notes — what next?", [
			"Work on the workflow",
			"Back to idle",
		]);
		if (choice === "Work on the workflow") {
			// The same switch as /workflow improve: in the workflow scope's own S7 it is a
			// noop with a warning, so the selector's content never varies by scope.
			await switchScope(ctx, "workflow");
		} else if (choice === "Back to idle") applyState(ctx, "IDLE");
		// Dismissed: stay in S7. /proceed reopens the selector.
	}

	/**
	 * Commands never reach the model. A change that hands the baton to the agent starts a
	 * turn with one line, so it does not sit idle in the new state waiting for a message.
	 * `startTurn: false` writes the same line without starting anything, which is what a
	 * change carrying the human's own message does: that message starts the turn.
	 */
	async function sendTurn(
		ctx: ExtensionContext,
		content: string,
		details: Record<string, unknown>,
		options?: { startTurn?: boolean },
	): Promise<void> {
		if (!enabled || repair) return;
		const startTurn = options?.startTurn ?? true;
		const message = { customType: CHANGE_ENTRY, content, display: true, details };

		if (ctx.isIdle()) {
			pi.sendMessage(message, { triggerTurn: startTurn });
			return;
		}
		// Mid-turn: the request in flight carries the old state's prompt and tools.
		const waitForIdle = (ctx as Partial<ExtensionCommandContext>).waitForIdle;
		if (typeof waitForIdle === "function") {
			await waitForIdle.call(ctx);
			pi.sendMessage(message, { triggerTurn: startTurn });
			return;
		}
		pi.sendMessage(message, { deliverAs: "followUp", triggerTurn: startTurn });
	}

	/**
	 * The one place the plugin speaks as the human. It carries exactly the text they submitted —
	 * nothing added, nothing reworded — because that is the difference the agent relies on
	 * between an instruction and a notice.
	 */
	function sendHumanText(ctx: ExtensionContext, text: string): void {
		if (ctx.isIdle()) pi.sendUserMessage(text);
		else pi.sendUserMessage(text, { deliverAs: "followUp" });
	}

	/**
	 * The same line, for a change that starts no turn: it reaches the transcript, so the
	 * agent reads it on its next request, and nothing else happens. Displayed, so a
	 * missing notice is visible while the workflow itself is being worked on.
	 */
	async function sendNotice(ctx: ExtensionContext, content: string, details: Record<string, unknown>): Promise<void> {
		if (!enabled || repair) return;
		const message = { customType: CHANGE_ENTRY, content, display: true, details };

		if (ctx.isIdle()) {
			pi.sendMessage(message, { triggerTurn: false });
			return;
		}
		const waitForIdle = (ctx as Partial<ExtensionCommandContext>).waitForIdle;
		if (typeof waitForIdle === "function") {
			await waitForIdle.call(ctx);
			pi.sendMessage(message, { triggerTurn: false });
			return;
		}
		pi.sendMessage(message, { deliverAs: "followUp", triggerTurn: false });
	}

	async function announce(ctx: ExtensionContext, from: State, to: State, carried?: string): Promise<void> {
		const content = handoverFor(from, to);
		if (content !== null && from !== to) {
			// With the human's own words along, the line must not start the turn: their message
			// does, so the agent reads both in one request, the machine's line first.
			await sendTurn(ctx, content, { from, to }, { startTurn: carried === undefined });
			if (carried !== undefined) sendHumanText(ctx, carried);
			return;
		}
		const notice = noticeFor(from, to, { scope: current, quickPass: quickPass[current] });
		if (notice !== null) await sendNotice(ctx, notice, { from, to });
		if (carried !== undefined) sendHumanText(ctx, carried);
	}

	/**
	 * The state persisted in the session record, per scope, plus the scope that was
	 * current. The last entry per scope wins; the last entry overall names the current
	 * scope. An entry without a scope is an older one and belongs to the project scope,
	 * so an existing session resumes exactly where it was.
	 */
	function restoreStates(ctx: ExtensionContext): { states: Record<Scope, State>; current: Scope } {
		const restored: Record<Scope, State> = { project: "IDLE", workflow: "IDLE" };
		let currentScope: Scope = DEFAULT_SCOPE;
		for (const entry of ctx.sessionManager.getEntries()) {
			if (entry.type !== "custom" || entry.customType !== STATE_ENTRY) continue;
			const data = (entry as { data?: { state?: unknown; scope?: unknown; current?: unknown } }).data;
			if (!data || !isState(data.state)) continue;
			const scope = isScope(data.scope) ? data.scope : DEFAULT_SCOPE;
			restored[scope] = data.state;
			// An entry from before scopes existed has no `current`: its scope is the
			// project scope, and that is where the session was.
			currentScope = isScope(data.current) ? data.current : scope;
		}
		return { states: restored, current: currentScope };
	}

	/**
	 * Where one scope resumes. The iteration record is authoritative for the session that
	 * owns it; the state persisted in the session record is the fallback for everything
	 * else, because a quick pass never has one.
	 */
	function resolveResumeState(ctx: ExtensionContext, scope: Scope): State {
		const record = readIterationRecord(recordPath(ctx, scope));
		const me = ctx.sessionManager.getSessionId();
		if (record && record.sessionId === me && canOwnIteration(record.state)) return record.state;
		return states[scope];
	}

	/**
	 * Move the session to the other track. Nothing is written to either scope's
	 * artifacts: the scope we leave keeps its state and its record, and the one we enter
	 * resumes its own. A running turn is aborted first — its prompt and permissions were
	 * built for the scope we are leaving.
	 *
	 * The two switches are one switch: `improve` and `project` name a destination and
	 * nothing else. Neither turns an `IDLE` target into `S1`, and neither starts a turn —
	 * the human switched in order to speak in that scope, so the next turn is their own
	 * message. What the switch writes is at most one line (`switchLine`).
	 */
	async function switchScope(ctx: ExtensionContext, to: Scope): Promise<void> {
		if (repair) {
			ctx.ui.notify("Repair mode: the scopes are not available here. Fix the plugin and restart pi.", "error");
			return;
		}
		if (to === current) {
			ctx.ui.notify(`Already in the ${to} scope (${state()}). Nothing to switch to.`, "warning");
			return;
		}
		if (!ctx.isIdle()) ctx.abort();

		const from = current;
		current = to;
		persist(ctx);
		refreshBlocked(ctx, to);
		checkConsistency(ctx);
		syncTools(ctx);
		syncLabel(ctx);
		if (repair) return;

		const line = switchLine(to, states[to], quickPass[to]);
		if (line) await sendNotice(ctx, line, { from, to, state: states[to] });
		ctx.ui.notify(
			`Switched from the ${from} scope to the ${to} scope: ${label(states[to], { repair: false, quickPass: quickPass[to], scope: to })}.`,
			"info",
		);
	}

	// ------------------------------------------------------------------
	// permissions
	// ------------------------------------------------------------------

	function editAllowed(ctx: ExtensionContext, filePath: string): boolean {
		const p = policy(repair ? REPAIR_STATE : state());
		const absolute = resolvePath(ctx.cwd, filePath);
		switch (p.edit) {
			case "any":
				// The scope's root, minus the boundary: the project scope never edits workflow/.
				return editableInScope(ctx.cwd, current, absolute);
			case "none":
				return false;
			case "specs": {
				const root = specsDirOf(ctx.cwd, current);
				if (!absolute.startsWith(`${root}/`)) return false;
				const relative = absolute.slice(root.length + 1);
				return relative.endsWith(".md") && !relative.includes("/");
			}
			case "plan":
				return absolute === planPath(ctx, current);
			case "workflow": {
				const root = rootOf(ctx.cwd, "workflow");
				return absolute === root || absolute.startsWith(`${root}/`);
			}
		}
	}

	function editDeniedReason(ctx: ExtensionContext): string {
		const shown = repair ? REPAIR_STATE : state();
		const p = policy(shown);
		switch (p.edit) {
			case "none":
				return `No file may be modified in ${shown} (${current} scope).`;
			case "specs":
				return `Only .md files directly under ${specsDirOf(ctx.cwd, current)}/ may be modified in ${shown} (${current} scope).`;
			case "plan":
				return `Only ${planPath(ctx, current)} may be modified in ${shown} (${current} scope).`;
			case "workflow":
				return `Only files under ${WORKFLOW_DIR}/ may be modified in ${shown}.`;
			case "any":
				return "";
		}
	}

	// ------------------------------------------------------------------
	// events
	// ------------------------------------------------------------------

	pi.on("session_start", async (_event, ctx) => {
		// Print and JSON runs have no dialogs, so approval, the S7 selector and the S6
		// conflict dialog cannot work. Off by default there, and it reuses the kill
		// switch: every handler already refuses when `enabled` is false.
		if (!ctx.hasUI && process.env[HEADLESS_ENV] !== "1") {
			enabled = false;
			if (!headlessNoticeShown) {
				headlessNoticeShown = true;
				process.stderr.write(
					`[workflow] inactive in headless mode (${ctx.mode}); set ${HEADLESS_ENV}=1 to enable it.\n`,
				);
			}
			return;
		}

		const restored = restoreStates(ctx);
		current = restored.current;
		for (const scope of SCOPES) {
			states[scope] = restored.states[scope];
			blockedBy[scope] = null;
			quickPass[scope] = false;
			heldIteration[scope] = false;
			lostIterationNoticed[scope] = false;
		}

		baseTools = toolBaseline(ctx);

		if (!enabled) {
			ctx.ui.setStatus(STATUS_KEY, undefined);
			removeBadge(ctx);
			return;
		}
		installBadge(ctx);

		const me = ctx.sessionManager.getSessionId();

		// Another session switched to this one from the other scope and asked for its
		// scope to be current; the intent was left in that scope's record file.
		for (const scope of SCOPES) {
			if (!consumeFocus(recordPath(ctx, scope), me)) continue;
			if (current === scope) continue;
			current = scope;
			persist(ctx);
			ctx.ui.notify(`This session is now in the ${scope} scope: another session asked for it.`, "info");
		}

		// Closed backstage by another session: land in IDLE of the scope that was closed.
		syncClosed(ctx);

		// The iteration record is authoritative for the session that owns it: a session that was
		// disabled, reloaded or restarted comes back into its iteration, not into IDLE.
		for (const scope of SCOPES) {
			const resumed = resolveResumeState(ctx, scope);
			if (resumed === states[scope]) continue;
			states[scope] = resumed;
			persist(ctx, scope);
		}

		// `S8` is repair mode; a session that resumes in it can only be in repair mode.
		if (SCOPES.some((scope) => states[scope] === REPAIR_STATE)) {
			enterRepair(ctx, "a session resumed in S8, which only repair mode may enter");
			syncTools(ctx);
			syncLabel(ctx);
			return;
		}

		checkConsistency(ctx);
		if (repair) {
			syncTools(ctx);
			syncLabel(ctx);
			return;
		}

		for (const scope of SCOPES) {
			const path = recordPath(ctx, scope);
			const held = readIterationRecord(path);
			const mine = held && held.sessionId === me ? held : null;
			if (mine && canOwnIteration(mine.state)) {
				updateIterationRecord(path, me, states[scope]);
				heldIteration[scope] = true;
			} else if (ITERATION_STATES.includes(states[scope])) {
				// A missing iteration record is not a bug here: the state proves the iteration.
				recreateIterationRecord(ctx, scope);
				if (repair) return;
			}
			if (held && held.sessionId !== me) {
				ctx.ui.notify(
					`Iteration ${held.iterationId} is open in the ${scope} scope in session ${shortId(held.sessionId)} in ${held.state}. /proceed s switches to it; /resume picks it.`,
					"info",
				);
			}
		}

		refreshAllBlocked(ctx);
		syncTools(ctx);
		syncLabel(ctx);
	});

	pi.on("input", async (event, ctx) => {
		if (event.source === "extension") return;
		if (!enabled || repair) return;

		const effect = chatEffect(state());
		if (effect === "start") {
			applyState(ctx, "S1");
			return;
		}
		if (effect === "swallow") {
			void openSelector(ctx);
			return { action: "handled" };
		}
	});

	pi.on("before_agent_start", async (event, ctx) => {
		if (!enabled) return;
		checkConsistency(ctx);
		refreshBlocked(ctx);
		syncLabel(ctx);
		const sections = event.systemPromptOptions.sections;
		sections.workflow = statePrompt(repair ? REPAIR_STATE : state(), promptContext(ctx));
	});

	/**
	 * The section is set once per run, but the state can change inside a run (the
	 * agent's own `workflow_advance`). Re-assert it before every model request: drop
	 * the previous re-assertion and append the current one, so the model never reads a
	 * section that is a turn old. Idempotent: within one state it adds nothing.
	 */
	pi.on("context_with_system", async (event, ctx) => {
		if (!enabled) return undefined;
		checkConsistency(ctx);
		const section = statePrompt(repair ? REPAIR_STATE : state(), promptContext(ctx));
		const patched = reassertStateSection(event.messages, section);
		traceRequest(ctx, section, patched !== undefined, event.messages.length);
		return patched;
	});

	pi.on("tool_call", async (event, ctx): Promise<ToolCallEventResult | undefined> => {
		if (!enabled) return undefined;
		syncClosed(ctx);
		// Never enabled, in any state and also in repair mode: see POWERSHELL_TOOL.
		if (event.toolName === POWERSHELL_TOOL) {
			return {
				block: true,
				reason: `${POWERSHELL_TOOL} is deliberately never enabled by this workflow. Use ${GATED_SHELL_TOOL}(command, purpose, why_safe) where a command needs approval, or bash in S4 and S8.`,
			};
		}
		if (EDIT_TOOLS.includes(event.toolName)) {
			const input = event.input as { path?: unknown };
			const filePath = typeof input.path === "string" ? input.path : "";
			if (!editAllowed(ctx, filePath)) {
				return { block: true, reason: editDeniedReason(ctx) };
			}
			return undefined;
		}

		if (SHELL_TOOLS.includes(event.toolName)) {
			const p = policy(repair ? REPAIR_STATE : state());
			if (p.shell !== "free") {
				return {
					block: true,
					reason: `Shell is not directly available in ${state()}. Use ${GATED_SHELL_TOOL}(command, purpose, why_safe) so the human can approve it.`,
				};
			}
		}

		return undefined;
	});


	// ------------------------------------------------------------------
	// /proceed
	// ------------------------------------------------------------------

	/**
	 * `/proceed` in full, for the command and for the key. `carried` is the text the human had in
	 * the editor when they pressed the key: their own words, so they may become a user message —
	 * but only where the state really moved (see `announce`).
	 */
	async function proceed(raw: string, ctx: ExtensionContext, carried?: string): Promise<void> {
		if (!enabled) {
			ctx.ui.notify("The workflow is disabled in this session. /workflow enable turns it back on.", "error");
			return;
		}
		checkConsistency(ctx);
		if (repair) {
			ctx.ui.notify(
				`Repair mode (${REPAIR_STATE}): fix the plugin, then restart pi. Iteration record file: ${recordPath(ctx, current)}`,
				"error",
			);
			return;
		}

		const arg = parseCommandArg(raw);
		if (arg === null) {
			ctx.ui.notify(
				`Unknown argument "${raw.trim()}". Use /proceed, /proceed q, /proceed n or /proceed s.`,
				"error",
			);
			return;
		}

		const outcome = resolve(state(), arg);
		const from = state();
		// The prompt in flight was built for the old state. Changing it underneath
		// leaves the agent acting on instructions that no longer hold, so refuse
		// instead of applying it. `/proceed n` is the exception: it stops the run.
		const changesState =
			outcome.kind === "move" || outcome.kind === "start-iteration" || outcome.kind === "abort";
		if (changesState && arg !== "n" && !ctx.isIdle()) {
			ctx.ui.notify(
				`The agent is mid-turn: no state change now. Wait for it to finish, or press Esc. Still in ${state()} (${current} scope).`,
				"error",
			);
			return;
		}
		switch (outcome.kind) {
			case "abort": {
				const scope = current;
				const record = readIterationRecord(recordPath(ctx, scope));
				const me = ctx.sessionManager.getSessionId();
				const mine = record && record.sessionId === me ? record : null;
				if (!mine) {
					// A pass without an iteration has nothing to mark or release; it is
					// simply abandoned. `S1` holds no pass of its own.
					if (!QUICK_PASS_STATES.includes(state())) {
						ctx.ui.notify("There is nothing to abandon: this session holds no iteration.", "error");
						return;
					}
					if (!ctx.isIdle()) ctx.abort();
					clearScratch(rootOf(ctx.cwd, scope));
					applyState(ctx, outcome.to);
					await announce(ctx, from, outcome.to);
					ctx.ui.notify(
						"Quick pass abandoned. It had no plan and no iteration, so there is nothing to mark and nothing to release.",
						"info",
					);
					return;
				}
				if (!ctx.isIdle()) ctx.abort();
				markPlan(planPath(ctx, scope), templatePath(ctx), "aborted", mine.iterationId);
				clearScratch(rootOf(ctx.cwd, scope));
				clearIterationRecord(recordPath(ctx, scope), me);
				// We ended the iteration ourselves: without this, the next consistency check
				// would read the missing record as a lost one and warn about it.
				heldIteration[scope] = false;
				lostIterationNoticed[scope] = false;
				applyState(ctx, outcome.to);
				await announce(ctx, from, outcome.to);
				ctx.ui.notify(
					`Iteration ${mine.iterationId} aborted (${scope} scope). Its plan is marked aborted and moves to ${archiveDirOf(ctx.cwd, scope)}/ when the next iteration starts. Spec edits stay in ${specsDirOf(ctx.cwd, scope)}/ — note what is not implemented yet as TODO there. /proceed starts the next iteration.`,
					"info",
				);
				return;
			}
			case "move":
			case "start-iteration": {
				// Announce the intended destination: entering `S7` opens the selector, and its
				// answer may already have moved on by the time this resumes.
				const to = outcome.to;
				const moved = await guardedMove(ctx, to);
				const stayed = states[current] === to;
				// The human's text travels only where the state really changed and the destination
				// accepts a message. An extension-sent user message is not swallowed by the `input`
				// handler, so carrying one into `S7` would start a turn in a state that owns no input.
				const travel =
					carried !== undefined && (moved || stayed) && chatEffect(to) !== "swallow" ? carried : undefined;
				if (moved || stayed) await announce(ctx, from, to, travel);
				// Cleared only now: a move that announced nothing never read the editor.
				if (travel !== undefined) ctx.ui.setEditorText?.("");
				return;
			}
			case "switch": {
				const holder = readIterationRecord(recordPath(ctx, current));
				if (!holder) {
					ctx.ui.notify(
						`/proceed s: nothing is unfinished in the ${current} scope, there is no session to switch to.`,
						"error",
					);
					return;
				}
				if (holder.sessionId === ctx.sessionManager.getSessionId()) {
					ctx.ui.notify(
						`/proceed s: this session already holds the ${current} scope (${holder.state}). Nothing to switch to.`,
						"warning",
					);
					return;
				}
				await switchToHolder(ctx, holder);
				return;
			}
			case "selector":
				await openSelector(ctx);
				return;
			case "error":
				ctx.ui.notify(outcome.message, "error");
				return;
		}
	}

	pi.registerCommand("proceed", {
		description: "Advance the workflow state (q = quick pass, n = abandon the current pass, s = switch session)",
		getArgumentCompletions: (prefix) =>
			["q", "n", "s"]
				.filter((a) => a.startsWith(prefix))
				.map((a) => ({ value: a, label: a })),
		handler: proceed,
	});

	/**
	 * The same command from the keyboard, carrying whatever sits in the editor. The read is
	 * optional because only a terminal has an editor; headless and RPC contexts do not.
	 */
	async function proceedWithEditor(ctx: ExtensionContext): Promise<void> {
		const text = ctx.ui.getEditorText?.() ?? "";
		await proceed("", ctx, text.trim() === "" ? undefined : text);
	}

	for (const key of PROCEED_KEYS) {
		pi.registerShortcut(key, { description: PROCEED_KEY_DESCRIPTION, handler: proceedWithEditor });
	}

	// ------------------------------------------------------------------
	// /workflow — kill switch, repair mode and the way between the two scopes
	// ------------------------------------------------------------------

	pi.registerCommand("workflow", {
		description: "Workflow control: enable, disable, repair, or switch between the workflow and project scopes",
		getArgumentCompletions: (prefix) =>
			["enable", "disable", "improve", "project", "repair"]
				.filter((verb) => verb.startsWith(prefix))
				.map((verb) => ({ value: verb, label: verb })),
		handler: async (raw, ctx) => {
			const verb = raw.trim().toLowerCase();

			if (verb === "") {
				const me = ctx.sessionManager.getSessionId();
				if (!enabled) {
					ctx.ui.notify("Workflow disabled in this session.", "info");
					return;
				}
				const lines = SCOPES.map((scope) => {
					const record = readIterationRecord(recordPath(ctx, scope));
					const mine = record && record.sessionId === me ? record : null;
					const holder = !record
						? "free"
						: mine
							? `held here in ${record.state} (iteration ${record.iterationId})`
							: `session ${shortId(record.sessionId)} in ${record.state} (iteration ${record.iterationId})`;
					const mark = scope === current ? "→" : " ";
					const badge = repair ? "REPAIR" : label(states[scope], { repair: false, quickPass: quickPass[scope], scope });
					const blocked = blockedBy[scope] ? " (blocked)" : "";
					return `${mark} ${scope}: ${badge}${blocked} · record: ${holder}`;
				});
				ctx.ui.notify(`Workflow${repair ? " in REPAIR mode" : ""}:\n${lines.join("\n")}`, "info");
				return;
			}

			if (verb === "disable") {
				enabled = false;
				repair = false;
				repairCause = null;
				for (const scope of SCOPES) blockedBy[scope] = null;
				// Restore the pre-governance baseline; the live set only adds tools that
				// appeared after the baseline was captured (an MCP server, `/tools`).
				pi.setActiveTools([...new Set([...baseTools, ...configuredTools()])]);
				ctx.ui.setStatus(STATUS_KEY, undefined);
				removeBadge(ctx);
				ctx.ui.notify(
					"Workflow disabled for this session: normal tools restored, nothing governs. Nothing was written — the iteration records, both PLAN.md files and the state record are untouched — so /workflow enable or a restart returns you exactly where you were.",
					"warning",
				);
				return;
			}

			if (verb === "enable") {
				if (enabled) {
					ctx.ui.notify(`The workflow is already enabled (${state()} in the ${current} scope).`, "info");
					return;
				}
				enabled = true;
				repair = false;
				repairCause = null;
				installBadge(ctx);
				// Disabling writes nothing, so re-enabling returns the session where it was:
				// the iteration record for an open iteration, the session record for everything else.
				let resumed = states[current];
				for (const scope of SCOPES) {
					const resolved = resolveResumeState(ctx, scope);
					states[scope] = resolved;
					if (scope === current) resumed = resolved;
				}
				applyState(ctx, resumed);
				checkConsistency(ctx);
				if (repair) return;
				if (SCOPES.some((scope) => states[scope] === REPAIR_STATE)) {
					enterRepair(ctx, "a session resumed in S8, which only repair mode may enter");
					return;
				}
				const record = readIterationRecord(recordPath(ctx, current));
				const mine = record && record.sessionId === ctx.sessionManager.getSessionId() ? record : null;
				ctx.ui.notify(
					mine
						? `Workflow enabled. Back in ${mine.state} (${current} scope), iteration ${mine.iterationId}.`
						: `Workflow enabled. Back in ${resumed} (${current} scope).`,
					"info",
				);
				return;
			}

			if (verb === "repair") {
				if (!enabled) {
					ctx.ui.notify("The workflow is disabled here. /workflow enable first.", "error");
					return;
				}
				if (repair) {
					ctx.ui.notify(
						`Already in repair mode (${REPAIR_STATE}). Fix the plugin, then restart pi. Iteration record file: ${recordPath(ctx, current)}`,
						"info",
					);
					return;
				}
				enterRepair(ctx, "the human asked to repair the plugin with /workflow repair");
				return;
			}

			if (verb === "improve" || verb === "project") {
				if (!enabled) {
					ctx.ui.notify(
						"The workflow is disabled here. /workflow enable first.",
						"error",
					);
					return;
				}
				// Only the destination differs: both switches resume the scope as it is, `IDLE`
				// included, and neither starts a turn.
				await switchScope(ctx, verb === "improve" ? "workflow" : "project");
				return;
			}

			ctx.ui.notify(
				`Unknown /workflow argument "${raw.trim()}". Use /workflow, /workflow enable, /workflow disable, /workflow repair, /workflow improve or /workflow project.`,
				"error",
			);
		},
	});

	// ------------------------------------------------------------------
	// agent-only advance
	// ------------------------------------------------------------------

	const advanceDocs = advanceToolDocs();
	const advanceTool: ToolDefinition = {
		name: ADVANCE_TOOL,
		label: "Workflow advance",
		description: advanceDocs.description,
		promptSnippet: advanceDocs.promptSnippet,
		parameters: Type.Object({
			state: Type.Optional(
				Type.String({ description: advanceDocs.parameterDescription }),
			),
		}),
		defaultActive: false,
		execute: async (
			_id,
			params: { state?: string },
			_signal,
			_onUpdate,
			ctx: ExtensionToolContext,
		) => {
			if (!enabled) return text("The workflow is disabled in this session.", true);
			checkConsistency(ctx);
			if (repair) return text(`Repair mode (${REPAIR_STATE}): fix the plugin, then restart pi.`, true);

			const from = state();
			const record = readIterationRecord(recordPath(ctx, current));
			const iterationOpen = record !== null && record.sessionId === ctx.sessionManager.getSessionId();
			const outcome = resolveAdvance(from, params.state, { iterationOpen });
			if (outcome.kind === "error") return text(outcome.message, true);

			applyState(ctx, outcome.to);
			return text(advanceNotice(from, outcome.to));
		},
	};
	pi.registerTool(advanceTool);

	// ------------------------------------------------------------------
	// self-check
	// ------------------------------------------------------------------

	const stateTool: ToolDefinition = {
		name: STATE_TOOL,
		label: "Workflow state",
		description:
			"Report the current workflow state: purpose, what may and may not be touched right now, valid commands, and who holds the workflow. Read-only.",
		promptSnippet: "Report the current workflow state and permissions (read-only).",
		promptGuidelines: [
			`Use ${STATE_TOOL} when the workflow state or your permissions look inconsistent.`,
		],
		parameters: Type.Object({}),
		defaultActive: false,
		execute: async (_id, _params, _signal, _onUpdate, ctx: ExtensionToolContext) => {
			checkConsistency(ctx);
			const me = ctx.sessionManager.getSessionId();
			if (!enabled) {
				const resume = resolveResumeState(ctx, current);
				return text(
					`[workflow] disabled in this session. Nothing governs here; /workflow enable resumes in ${resume} (${current} scope).`,
				);
			}
			const effective = repair ? REPAIR_STATE : state();
			const scopes = SCOPES.map((scope) => {
				const record = readIterationRecord(recordPath(ctx, scope));
				const holder = !record
					? "free"
					: record.sessionId === me
						? `held by this session in ${record.state} (iteration ${record.iterationId})`
						: `held by session ${shortId(record.sessionId)} in ${record.state} (iteration ${record.iterationId})`;
				const blocked = blockedBy[scope] ? " · blocked" : "";
				return `${scope}${scope === current ? " (current)" : ""}: ${states[scope]}${blocked} · record: ${holder}`;
			});
			const head = `[workflow] ${label(effective, { repair, scope: current })} · ${scopes.join(" | ")}`;
			return text(`${head}\n\n${statePrompt(effective, promptContext(ctx))}`);
		},
	};
	pi.registerTool(stateTool);

	// ------------------------------------------------------------------
	// human-approved shell
	// ------------------------------------------------------------------

	const gatedShellTool: ToolDefinition = {
		name: GATED_SHELL_TOOL,
		label: "Run command (approval required)",
		description:
			"Propose a shell command for human approval. Use it only when read, grep, find or ls cannot produce the same information: it is for what is not on disk. Do the work that does not depend on the output first, then ask, so approving the command produces the answer rather than starting the work. State the exact command, what it does, and why it cannot modify anything out of scope. The human approves or denies with one keypress; denied commands are not run. Output is truncated to 50KB / 2000 lines.",
		promptSnippet: "Propose a shell command for approval.",
		parameters: Type.Object({
			command: Type.String({ description: "The exact shell command to run." }),
			purpose: Type.String({ description: "A few words: what this command does." }),
			why_safe: Type.String({
				description: "Why this command cannot modify anything out of scope.",
			}),
		}),
		defaultActive: false,
		execute: async (
			_id,
			params: { command: string; purpose: string; why_safe: string },
			signal,
			_onUpdate,
			ctx: ExtensionToolContext,
		): Promise<AgentToolResult<unknown>> => {
			if (!enabled) return text("The workflow is disabled in this session.", true);
			checkConsistency(ctx);
			if (repair) return text(`Repair mode (${REPAIR_STATE}): fix the plugin, then restart pi.`, true);

			if (policy(repair ? REPAIR_STATE : state()).shell === "free") {
				return text(
					`Shell is free in ${repair ? REPAIR_STATE : state()}: use bash directly. ${GATED_SHELL_TOOL} is for read-only states.`,
					true,
				);
			}
			if (!ctx.hasUI) {
				return text(
					"No interactive UI is available, so this command cannot be approved. It was not run.",
					true,
				);
			}

			const approved = await ctx.ui.confirm(
				`Run this command?\n\n$ ${params.command}`,
				`Purpose: ${params.purpose}\nWhy safe: ${params.why_safe}`,
			);
			if (!approved) {
				return text("Denied by the human. The command was not run.", false);
			}

			// Run the shell directly instead of through the `bash` tool: that tool is
			// inactive precisely in the states that need this one, and a nested call
			// would be blocked by our own `tool_call` handler anyway.
			try {
				const result = await pi.exec("bash", ["-c", params.command], {
					cwd: ctx.cwd,
					signal,
				});
				const raw = [result.stdout, result.stderr]
					.filter((part) => part.trim().length > 0)
					.join("\n");
				const cut = truncateTail(raw.length > 0 ? raw : "(no output)", {
					maxLines: DEFAULT_MAX_LINES,
					maxBytes: DEFAULT_MAX_BYTES,
				});
				const body = cut.truncated
					? `${cut.content}\n\n[Output truncated: ${cut.outputLines} of ${cut.totalLines} lines ` +
						`(${formatSize(cut.outputBytes)} of ${formatSize(cut.totalBytes)}).]`
					: cut.content;
				const isError = result.code !== 0;
				return {
					content: [{ type: "text", text: body }],
					details: { approved: true, command: params.command, isError, exitCode: result.code },
					...(isError ? { isError: true } : {}),
				};
			} catch (error) {
				return text(
					`Command could not run: ${error instanceof Error ? error.message : String(error)}`,
					true,
				);
			}
		},
	};
	pi.registerTool(gatedShellTool);
}

function text(value: string, isError = false): AgentToolResult<unknown> {
	return {
		content: [{ type: "text", text: value }],
		details: { workflow: true },
		...(isError ? { isError: true } : {}),
	};
}

/** What the agent is told right after `workflow_advance` moved it. */
const ADVANCE_NOTICES: Record<string, string> = {
	"S3->S4": "Advanced from S3 to S4. Implement the plan now.",
	"S4->S6": "Advanced from S4 to S6. The human tests the result by hand.",
	"S3->S1": "Moved back from S3 to S1. The plan stays on disk and the iteration stays open, held by this session; the human decides what happens with it.",
	"S4->S3": "Moved back from S4 to S3. The iteration stays with this session; revise the plan, then advance to S4 again.",
};

function advanceNotice(from: State, to: State): string {
	return ADVANCE_NOTICES[`${from}->${to}`] ?? `Moved from ${from} to ${to}.`;
}
