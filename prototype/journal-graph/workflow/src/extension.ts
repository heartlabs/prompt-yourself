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
	markClosed,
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
	ARCHIVE_DIR,
	PLAN_FILE,
	TEMPLATE_FILE,
	markPlan,
	nextIterationId,
	planFileIterationId,
	startIteration,
} from "./artifacts.ts";
import { silenceForeignContextWarnings } from "./quiet.ts";
import {
	ADVANCE_TOOL,
	advanceToolDocs,
	BLOCKABLE_STATES,
	EDIT_TOOLS,
	GATED_SHELL_TOOL,
	ITERATION_STATES,
	QUICK_PASS_STATES,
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
	parseCommandArg,
	policy,
	resolve,
	resolveAdvance,
	shortId,
	statePrompt,
	type State,
} from "./machine.ts";

const SPECS_DIR = "specs";
const WORKFLOW_DIR = "workflow";
const STATE_ENTRY = "workflow-state";
/** A state change the agent was not present for, delivered as a custom message. */
const CHANGE_ENTRY = "workflow-state-change";
const STATUS_KEY = "workflow";
/** Headless runs are ungated unless this is `1` (see `session_start`). */
const HEADLESS_ENV = "PI_WORKFLOW";
const CLOSED_NOTICE =
	"This session's workflow was closed by another session. It is back in IDLE; its old state is not reused.";

/**
 * pi defines `powershell` as a built-in tool on every platform, even though it is
 * inactive by default (pi's default tool set is `read`, `bash`, `edit`, `write`).
 * This project never uses it and on macOS it can only fail, so the workflow keeps it
 * off in every state and refuses a call to it. Deliberate workaround: remove this
 * constant and its two uses to make the tool available again.
 */
const POWERSHELL_TOOL = "powershell";
/** Tools the plugin adds; they are never part of the user's configuration. */
const PLUGIN_TOOLS: readonly string[] = [GATED_SHELL_TOOL, ADVANCE_TOOL, STATE_TOOL];
/** Tools the plugin decides about; everything else stays exactly as configured. */
const MANAGED_TOOLS: readonly string[] = [
	...EDIT_TOOLS,
	...SHELL_TOOLS,
	POWERSHELL_TOOL,
	GATED_SHELL_TOOL,
	ADVANCE_TOOL,
	STATE_TOOL,
];

type SwitchCapableContext = ExtensionContext & {
	switchSession?: (sessionPath: string) => Promise<{ cancelled: boolean }>;
};

export default function workflowExtension(pi: ExtensionAPI): void {
	// Runs before session_start loads context files, so pi's warning about the
	// unreadable parent AGENTS.md never reaches the live TUI.
	silenceForeignContextWarnings(process.cwd());

	let state: State = "IDLE";
	/** Memory-only: cleared by restarting pi. */
	let repair = false;
	/** Why repair mode was entered, for the notices that follow. */
	let repairCause: string | null = null;
	/** Kill switch: `/workflow disable`. Never persisted, so a restart re-enables it. */
	let enabled = true;
	let blockedBy: IterationRecord | null = null;
	/** Memory-only: this session owned an iteration since it started, so its loss can be named. */
	let heldIteration = false;
	let lostIterationNoticed = false;
	/** Tool set the user configured, captured before we start editing it. */
	let baseTools: string[] = [];
	/** The live TUI, so a state change can repaint the badge on the editor border. */
	let editorTui: { requestRender(): void } | null = null;
	/** One stderr line per process, however often a headless start fires. */
	let headlessNoticeShown = false;

	// ------------------------------------------------------------------
	// helpers
	// ------------------------------------------------------------------

	function recordPath(ctx: ExtensionContext): string {
		return recordPathFor(ctx.sessionManager.getSessionDir());
	}

	/**
	 * One line per model request: the state, the prompt section, the tools we asked
	 * for and whether we patched the request. It never reaches the model — it is a
	 * log for working out afterwards which requests lost the provider's cache.
	 */
	function traceRequest(ctx: ExtensionContext, section: string, patched: boolean, messages: number): void {
		try {
			const file = tracePathFor(ctx.sessionManager.getSessionDir());
			mkdirSync(dirname(file), { recursive: true });
			const line = {
				at: Date.now(),
				state,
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

	function persist(ctx: ExtensionContext): void {
		pi.appendEntry(STATE_ENTRY, { state, at: new Date().toISOString() });
	}

	function promptContext(ctx: ExtensionContext) {
		const record = enabled ? readIterationRecord(recordPath(ctx)) : null;
		const mine = record && record.sessionId === ctx.sessionManager.getSessionId() ? record : null;
		return {
			blockedBy: blockedBy
				? { state: blockedBy.state, sessionId: blockedBy.sessionId }
				: null,
			repair,
			specsDir: `${resolvePath(ctx.cwd, SPECS_DIR)}/`,
			planFile: PLAN_FILE,
			workflowDir: `${resolvePath(ctx.cwd, WORKFLOW_DIR)}/`,
			iteration: mine ? mine.iterationId : null,
		};
	}

	/** Absolute path of the governed `PLAN.md`. */
	function planPath(ctx: ExtensionContext): string {
		return resolvePath(ctx.cwd, PLAN_FILE);
	}

	/** Absolute path of the empty-plan template the plugin writes from. */
	function templatePath(ctx: ExtensionContext): string {
		return resolvePath(ctx.cwd, TEMPLATE_FILE);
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
			text: () => (enabled ? label(state, { repair }) : ""),
			color: () => labelColor(state, { blocked: Boolean(blockedBy), repair }),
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
	 * Recompute who is blocking us. Called on entry, on transitions and before
	 * every run, so the label and the prompt never disagree with the file.
	 */
	function refreshBlocked(ctx: ExtensionContext): void {
		if (repair) {
			blockedBy = null;
			return;
		}
		const me = ctx.sessionManager.getSessionId();
		const record = readIterationRecord(recordPath(ctx));
		blockedBy =
			record && record.sessionId !== me && BLOCKABLE_STATES.includes(state) ? record : null;
	}

	function syncTools(ctx: ExtensionContext): void {
		const effective = repair ? REPAIR_STATE : state;
		const p = policy(effective);
		// Start from the user's configuration and from whatever is active now, so tools
		// that appeared after session_start (an MCP server, `/tools`) survive a transition.
		const next = new Set([...baseTools, ...configuredTools()]);
		for (const tool of MANAGED_TOOLS) next.delete(tool);

		if (p.edit !== "none") {
			for (const tool of EDIT_TOOLS) if (baseTools.includes(tool)) next.add(tool);
		}
		if (p.shell === "free") {
			for (const tool of SHELL_TOOLS) if (baseTools.includes(tool)) next.add(tool);
		} else {
			next.add(GATED_SHELL_TOOL);
		}
		if (p.advance) next.add(ADVANCE_TOOL);
		// Always available: it is how the agent checks itself when anything looks off.
		next.add(STATE_TOOL);

		pi.setActiveTools([...next]);
	}

	/**
	 * Everything active now, minus the tools the plugin adds on its own. Only the active
	 * set: `getAllTools()` also lists registered definitions that are inactive by default
	 * (`powershell`, `codemode`, `tool_search`, …), and switching those on would override
	 * the human's tool configuration. A tool that appears later — an MCP server, `/tools` —
	 * arrives active, so it is still picked up here.
	 */
	function configuredTools(): string[] {
		return [...new Set(pi.getActiveTools())].filter((tool) => !PLUGIN_TOOLS.includes(tool));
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

	function applyState(ctx: ExtensionContext, next: State, options?: { persist?: boolean }): void {
		const previous = state;
		state = next;

		if (options?.persist !== false) persist(ctx);

		// The iteration record exists only while an iteration is open, so it is cleared only where an iteration ends.
		// Every other move inside S1–S6 and S8 keeps it and records the new state.
		const record = readIterationRecord(recordPath(ctx));
		const mine = record !== null && record.sessionId === ctx.sessionManager.getSessionId();

		// Reaching S7 is how a completed iteration ends: one status line, then the
		// the iteration record goes. The plan itself stays until the next iteration archives it — and
		// only the plan of this iteration is marked, never one a quick pass left over.
		if (next === "S7") markPlan(planPath(ctx), templatePath(ctx), "completed", mine ? record.iterationId : null);

		if (mine) {
			if (endsIteration(next)) clearIterationRecord(recordPath(ctx), ctx.sessionManager.getSessionId());
			else updateIterationRecord(recordPath(ctx), ctx.sessionManager.getSessionId(), next);
		}
		// An iteration record can only be lost while an iteration is open; either way, an ending means
		// there is nothing left to miss.
		if (endsIteration(next)) {
			heldIteration = false;
			lostIterationNoticed = false;
		}

		refreshBlocked(ctx);
		syncTools(ctx);
		syncLabel(ctx);

		if (state === "S7") void openSelector(ctx);
	}

	function enterRepair(ctx: ExtensionContext, cause?: string): void {
		if (!repair) {
			repair = true;
			if (cause) repairCause = cause;
			ctx.ui.notify(
				`Workflow repair mode: ${repairCause ?? "the iteration record and the sessions disagree"}. Every session is locked to S8 (REPAIR). Fix the plugin, then restart pi. If it comes back, delete ${recordPath(ctx)} or run /workflow disable.`,
				"error",
			);
		}
		state = REPAIR_STATE;
		refreshBlocked(ctx);
		syncTools(ctx);
		syncLabel(ctx);
	}

	/**
	 * A tombstone means another session closed this one backstage. `session_start`
	 * reads it, but a turn already in flight never reaches that point: it would keep
	 * writing under an iteration record it lost, and the record check would then send it to
	 * REPAIR instead of the IDLE the spec promises. So check it wherever the plugin
	 * is about to act on the state, and in `tool_call` before a tool runs.
	 */
	function syncClosed(ctx: ExtensionContext): void {
		if (!enabled) return;
		if (!consumeClosed(recordPath(ctx), ctx.sessionManager.getSessionId())) return;
		applyState(ctx, "IDLE");
		ctx.ui.notify(CLOSED_NOTICE, "warning");
	}

	/**
	 * Detect what the plugin cannot explain, at any point: a record that contradicts this
	 * session (repair), an iteration that is certain in `S2`/`S3` but has no record
	 * (re-create), or a record this session held and lost where nothing on disk proves it
	 * (say so once).
	 */
	function checkConsistency(ctx: ExtensionContext): void {
		if (!enabled || repair) return;
		syncClosed(ctx);
		const me = ctx.sessionManager.getSessionId();
		const record = readIterationRecord(recordPath(ctx));

		if (record && record.sessionId === me) {
			heldIteration = true;
			lostIterationNoticed = false;
		}
		if (recordConflict(record, me, state)) {
			enterRepair(ctx);
			return;
		}
		if (record) return;

		if (ITERATION_STATES.includes(state)) {
			recreateIterationRecord(ctx);
			return;
		}
		// A record may be held in `S1`, `S4`–`S6` and `S8` without the state proving it —
		// `S2`/`S3` re-create it instead — so a loss there is real but invisible on disk and
		// is named once. `QUICK_PASS_STATES` is deliberately not the test here: it also
		// decides whether `/proceed n` has a quick pass to abandon, and `S1` has none.
		if (heldIteration && !lostIterationNoticed && canOwnIteration(state) && !ITERATION_STATES.includes(state)) {
			lostIterationNoticed = true;
			const tail =
				state === "S1"
					? "The next /proceed starts a new iteration; the plan on disk stays unmarked until that one archives it."
					: state === "S8"
						? "Leaving S8 for IDLE ends the iteration here, with nothing left to release; the plan on disk stays unmarked until the next iteration archives it."
						: "It continues as a quick pass: S3 is no longer reachable and its plan will not be marked. The next iteration archives it, unmarked.";
			ctx.ui.notify(
				`The workflow iteration record is gone, so this session is no longer inside an iteration. ${tail}`,
				"warning",
			);
		}
	}

	/**
	 * An iteration that is certain in `S2`/`S3` without a record recovers its id from
	 * the plan on disk; only a planless `S2`/`S3` allocates a fresh one. Nothing on
	 * disk moves: a plan that is already there belongs to this session.
	 */
	function recreateIterationRecord(ctx: ExtensionContext): void {
		const path = recordPath(ctx);
		const planId = planFileIterationId(planPath(ctx));
		const next =
			planId ??
			nextIterationId(
				resolvePath(ctx.cwd, ARCHIVE_DIR),
				readRecordFile(path).lastIterationId,
			);
		const attempt = takeIterationRecord(path, ctx.sessionManager.getSessionId(), sessionPath(ctx), state, next);
		if (!attempt.ok) {
			enterRepair(ctx, "the iteration record could not be re-created");
			return;
		}
		heldIteration = true;
	}

	/** Move that may start an iteration. Returns false when another session owns the iteration. */
	async function guardedMove(ctx: ExtensionContext, to: State): Promise<boolean> {
		if (to === "S2") {
			// Starting an iteration is one transaction: archive the last plan, write the
			// template, allocate the id and write the iteration record. A rework round
			// trip arrives here too and only refreshes the state, because the iteration
			// is already ours.
			const attempt = startIteration({
				recordFile: recordPath(ctx),
				planFile: planPath(ctx),
				templateFile: templatePath(ctx),
				archiveDir: resolvePath(ctx.cwd, ARCHIVE_DIR),
				sessionId: ctx.sessionManager.getSessionId(),
				sessionPath: sessionPath(ctx),
				state: to,
			});
			if (!attempt.ok) {
				if (attempt.reason === "held") {
					refreshBlocked(ctx);
					syncLabel(ctx);
					await reportBlocked(ctx, attempt.holder, to);
					return false;
				}
				enterRepair(
					ctx,
					`${attempt.message} (${attempt.path}), so the iteration could not start`,
				);
				return false;
			}
		}

		applyState(ctx, to);
		return true;
	}

	async function reportBlocked(ctx: ExtensionContext, holder: IterationRecord, to: State): Promise<void> {
		const who = `session ${shortId(holder.sessionId)} (${holder.state}, iteration ${holder.iterationId})`;

		if (holder.state === "S6" && ctx.hasUI) {
			const choice = await ctx.ui.select(
				`Another session is in S6 and holds the workflow: ${who}.\nApproving would put this session in ${to}.`,
				["Switch to it", "Close it and continue"],
			);
			if (choice === "Switch to it") {
				await switchToSession(ctx, holder);
				return;
			}
			if (choice === "Close it and continue") {
				markClosed(recordPath(ctx), holder.sessionId);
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

	async function switchToSession(ctx: SwitchCapableContext, holder: IterationRecord): Promise<void> {
		if (typeof ctx.switchSession !== "function") {
			ctx.ui.notify(
				`Switching needs a session-capable context. Session ${shortId(holder.sessionId)} holds the workflow in ${holder.state}.`,
				"error",
			);
			return;
		}
		if (!holder.sessionPath) {
			ctx.ui.notify(
				`Session ${shortId(holder.sessionId)} has no session file recorded in the iteration record.`,
				"error",
			);
			return;
		}
		const result = await ctx.switchSession(holder.sessionPath);
		if (result.cancelled) ctx.ui.notify("Switch cancelled.", "info");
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
			"Improve the workflow",
			"Back to idle",
		]);
		if (choice === "Improve the workflow") {
			applyState(ctx, "S8");
			await handover(ctx, "S7", "S8");
		} else if (choice === "Back to idle") applyState(ctx, "IDLE");
		// Dismissed: stay in S7. /proceed reopens the selector.
	}

	/**
	 * Commands never reach the model, so a human gate that hands the baton to the
	 * agent would leave it idle in the new state — and in S2–S4 the only way to give
	 * it a turn is a message, which takes the work back to S1. This starts the turn.
	 */
	async function handover(ctx: ExtensionContext, from: State, to: State): Promise<void> {
		const content = handoverFor(from, to);
		if (!content || !enabled || repair || from === to) return;
		const message = { customType: CHANGE_ENTRY, content, display: true, details: { from, to } };

		if (ctx.isIdle()) {
			pi.sendMessage(message, { triggerTurn: true });
			return;
		}
		// Mid-turn: the request in flight carries the old state's prompt and tools.
		const waitForIdle = (ctx as Partial<ExtensionCommandContext>).waitForIdle;
		if (typeof waitForIdle === "function") {
			await waitForIdle.call(ctx);
			pi.sendMessage(message, { triggerTurn: true });
			return;
		}
		pi.sendMessage(message, { deliverAs: "followUp", triggerTurn: true });
	}

	function restoreState(ctx: ExtensionContext): State {
		let restored: State = "IDLE";
		for (const entry of ctx.sessionManager.getEntries()) {
			if (entry.type !== "custom" || entry.customType !== STATE_ENTRY) continue;
			const data = (entry as { data?: { state?: unknown } }).data;
			if (data && isState(data.state)) restored = data.state;
		}
		return restored;
	}

	/**
	 * Where this session resumes. The iteration record is authoritative for the session
	 * that owns it; the state persisted in the session record is the fallback for
	 * everything else, because a quick pass never has one. `session_start` and
	 * `/workflow enable` resolve the state the same way.
	 */
	function resolveResumeState(ctx: ExtensionContext): State {
		const record = readIterationRecord(recordPath(ctx));
		const me = ctx.sessionManager.getSessionId();
		if (record && record.sessionId === me && canOwnIteration(record.state)) return record.state;
		return restoreState(ctx);
	}

	// ------------------------------------------------------------------
	// permissions
	// ------------------------------------------------------------------

	function editAllowed(ctx: ExtensionContext, filePath: string): boolean {
		const p = policy(repair ? REPAIR_STATE : state);
		const absolute = resolvePath(ctx.cwd, filePath);
		switch (p.edit) {
			case "any":
				return true;
			case "none":
				return false;
			case "specs": {
				const root = resolvePath(ctx.cwd, SPECS_DIR);
				if (!absolute.startsWith(`${root}/`)) return false;
				const relative = absolute.slice(root.length + 1);
				return relative.endsWith(".md") && !relative.includes("/");
			}
			case "plan":
				return absolute === resolvePath(ctx.cwd, PLAN_FILE);
			case "workflow": {
				const root = resolvePath(ctx.cwd, WORKFLOW_DIR);
				return absolute === root || absolute.startsWith(`${root}/`);
			}
		}
	}

	function editDeniedReason(ctx: ExtensionContext): string {
		const p = policy(repair ? REPAIR_STATE : state);
		switch (p.edit) {
			case "none":
				return `No file may be modified in ${state}.`;
			case "specs":
				return `Only .md files directly under ${SPECS_DIR}/ may be modified in ${state}.`;
			case "plan":
				return `Only ${PLAN_FILE} may be modified in ${state}.`;
			case "workflow":
				return `Only files under ${WORKFLOW_DIR}/ may be modified in ${state}.`;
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

		state = restoreState(ctx);
		blockedBy = null;

		baseTools = configuredTools();

		if (!enabled) {
			ctx.ui.setStatus(STATUS_KEY, undefined);
			removeBadge(ctx);
			return;
		}
		installBadge(ctx);

		const path = recordPath(ctx);
		const me = ctx.sessionManager.getSessionId();

		// Closed backstage by another session: land in IDLE, never resume the work.
		if (consumeClosed(path, me)) {
			state = "IDLE";
			persist(ctx);
			ctx.ui.notify(CLOSED_NOTICE, "warning");
		}

		// The iteration record is authoritative for the session that owns it: a session that was
		// disabled, reloaded or restarted comes back into its iteration, not into IDLE.
		const held = readIterationRecord(path);
		const mine = held && held.sessionId === me ? held : null;
		const resumed = resolveResumeState(ctx);
		if (resumed !== state) {
			state = resumed;
			persist(ctx);
		}

		checkConsistency(ctx);
		if (repair) {
			syncTools(ctx);
			syncLabel(ctx);
			return;
		}

		if (mine && canOwnIteration(mine.state)) {
			updateIterationRecord(path, me, state);
			heldIteration = true;
		} else if (ITERATION_STATES.includes(state)) {
			// A missing iteration record is not a bug here: the state proves the iteration.
			recreateIterationRecord(ctx);
			if (repair) return;
		}

		if (held && held.sessionId !== me) {
			ctx.ui.notify(
				`Iteration ${held.iterationId} is open in session ${shortId(held.sessionId)} in ${held.state}. /proceed s switches to it; /resume picks it.`,
				"info",
			);
		}

		refreshBlocked(ctx);
		syncTools(ctx);
		syncLabel(ctx);
	});

	pi.on("input", async (event, ctx) => {
		if (event.source === "extension") return;
		if (!enabled || repair) return;

		const effect = chatEffect(state);
		if (effect === "start") {
			applyState(ctx, "S1");
			return;
		}
		if (effect === "takeover") {
			if (!ctx.isIdle()) ctx.abort();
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
		sections.workflow = statePrompt(repair ? REPAIR_STATE : state, promptContext(ctx));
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
		const section = statePrompt(repair ? REPAIR_STATE : state, promptContext(ctx));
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
			const p = policy(state);
			if (p.shell !== "free") {
				return {
					block: true,
					reason: `Shell is not directly available in ${state}. Use ${GATED_SHELL_TOOL}(command, purpose, why_safe) so the human can approve it.`,
				};
			}
		}

		return undefined;
	});

	// ------------------------------------------------------------------
	// /proceed
	// ------------------------------------------------------------------

	pi.registerCommand("proceed", {
		description: "Advance the workflow state (q = quick pass, n = abandon the current pass, s = switch session)",
		getArgumentCompletions: (prefix) =>
			["q", "n", "s"]
				.filter((a) => a.startsWith(prefix))
				.map((a) => ({ value: a, label: a })),
		handler: async (raw, ctx) => {
			if (!enabled) {
				ctx.ui.notify("The workflow is disabled in this session. /workflow enable turns it back on.", "error");
				return;
			}
			checkConsistency(ctx);
			if (repair) {
				ctx.ui.notify(
					`Repair mode (${REPAIR_STATE}): the iteration record and the sessions disagree. Fix the plugin, then restart pi. Iteration record file: ${recordPath(ctx)}`,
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

			const outcome = resolve(state, arg);
			const from = state;
			// The prompt in flight was built for the old state. Changing it underneath
			// leaves the agent acting on instructions that no longer hold, so refuse
			// instead of applying it. `/proceed n` is the exception: it stops the run.
			const changesState =
				outcome.kind === "move" || outcome.kind === "start-iteration" || outcome.kind === "abort";
			if (changesState && arg !== "n" && !ctx.isIdle()) {
				ctx.ui.notify(
					`The agent is mid-turn: no state change now. Wait for it to finish, or press Esc. Still in ${state}.`,
					"error",
				);
				return;
			}
			switch (outcome.kind) {
				case "abort": {
					const record = readIterationRecord(recordPath(ctx));
					const me = ctx.sessionManager.getSessionId();
					const mine = record && record.sessionId === me ? record : null;
					if (!mine) {
						// A pass without an iteration has nothing to mark or release; it is
						// simply abandoned. `S1` holds no pass of its own.
						if (!QUICK_PASS_STATES.includes(state)) {
							ctx.ui.notify("There is nothing to abandon: this session holds no iteration.", "error");
							return;
						}
						if (!ctx.isIdle()) ctx.abort();
						applyState(ctx, outcome.to);
						ctx.ui.notify(
							"Quick pass abandoned. It had no plan and no iteration, so there is nothing to mark and nothing to release.",
							"info",
						);
						return;
					}
					if (!ctx.isIdle()) ctx.abort();
					markPlan(planPath(ctx), templatePath(ctx), "aborted", mine.iterationId);
					clearIterationRecord(recordPath(ctx), me);
					// We ended the iteration ourselves: without this, the next consistency check
					// would read the missing record as a lost one and warn about it.
					heldIteration = false;
					lostIterationNoticed = false;
					applyState(ctx, outcome.to);
					ctx.ui.notify(
						`Iteration ${mine.iterationId} aborted. Its plan is marked aborted and moves to ${ARCHIVE_DIR}/ when the next iteration starts. Spec edits stay in ${SPECS_DIR}/ — note what is not implemented yet as TODO there. /proceed starts the next iteration.`,
						"info",
					);
					return;
				}
				case "move":
				case "start-iteration":
					await guardedMove(ctx, outcome.to);
					await handover(ctx, from, state);
					return;
				case "switch": {
					const holder = readIterationRecord(recordPath(ctx));
					if (!holder) {
						ctx.ui.notify(
							"/proceed s: nothing is unfinished, there is no session to switch to.",
							"error",
						);
						return;
					}
					if (holder.sessionId === ctx.sessionManager.getSessionId()) {
						ctx.ui.notify(
							`/proceed s: this session already holds the workflow (${holder.state}). Nothing to switch to.`,
							"warning",
						);
						return;
					}
					await switchToSession(ctx, holder);
					return;
				}
				case "selector":
					await openSelector(ctx);
					return;
				case "error":
					ctx.ui.notify(outcome.message, "error");
					return;
			}
		},
	});

	// ------------------------------------------------------------------
	// /workflow — kill switch and the way into S8 from anywhere
	// ------------------------------------------------------------------

	pi.registerCommand("workflow", {
		description: "Workflow control: enable, disable, or jump to S8 IMPROVING",
		getArgumentCompletions: (prefix) =>
			["enable", "disable", "improve"]
				.filter((verb) => verb.startsWith(prefix))
				.map((verb) => ({ value: verb, label: verb })),
		handler: async (raw, ctx) => {
			const verb = raw.trim().toLowerCase();

			if (verb === "") {
				const record = enabled ? readIterationRecord(recordPath(ctx)) : null;
				const mine =
					record && record.sessionId === ctx.sessionManager.getSessionId() ? record : null;
				const iteration = mine ? `Iteration ${mine.iterationId}. ` : "";
				const holder = !record
					? "free"
					: `${shortId(record.sessionId)} in ${record.state} (iteration ${record.iterationId})`;
				ctx.ui.notify(
					enabled
						? `${iteration}Workflow ${repair ? "REPAIR" : state}${blockedBy ? " (blocked)" : ""}. record: ${holder}.`
						: "Workflow disabled in this session.",
					"info",
				);
				return;
			}

			if (verb === "disable") {
				enabled = false;
				repair = false;
				repairCause = null;
				blockedBy = null;
				state = "IDLE";
				pi.setActiveTools([...new Set([...baseTools, ...configuredTools()])]);
				ctx.ui.setStatus(STATUS_KEY, undefined);
				removeBadge(ctx);
				ctx.ui.notify(
					"Workflow disabled for this session: normal tools restored, nothing governs. Nothing was written — the iteration record, PLAN.md and the state record are untouched — so /workflow enable or a restart returns you exactly where you were.",
					"warning",
				);
				return;
			}

			if (verb === "enable") {
				if (enabled) {
					ctx.ui.notify(`The workflow is already enabled (${state}).`, "info");
					return;
				}
				enabled = true;
				repair = false;
				repairCause = null;
				installBadge(ctx);
				// Disabling writes nothing, so re-enabling returns the session where it was:
				// the iteration record for an open iteration, the session record for everything else.
				const resolved = resolveResumeState(ctx);
				applyState(ctx, resolved);
				checkConsistency(ctx);
				if (repair) return;
				const record = readIterationRecord(recordPath(ctx));
				const mine = record && record.sessionId === ctx.sessionManager.getSessionId() ? record : null;
				ctx.ui.notify(
					mine
						? `Workflow enabled. Back in ${mine.state}, iteration ${mine.iterationId}.`
						: `Workflow enabled. Back in ${resolved}.`,
					"info",
				);
				return;
			}

			if (verb === "improve") {
				if (!enabled) {
					ctx.ui.notify(
						"The workflow is disabled here, so S8 does not apply. /workflow enable first.",
						"error",
					);
					return;
				}
				if (repair) {
					ctx.ui.notify(`Already in repair mode (${REPAIR_STATE}).`, "warning");
					return;
				}
				if (!ctx.isIdle()) ctx.abort();
				const from = state;
				applyState(ctx, "S8");
				await handover(ctx, from, "S8");
				ctx.ui.notify(
					"S8 IMPROVING: the workflow is the target, edits are limited to workflow/.",
					"info",
				);
				return;
			}

			ctx.ui.notify(
				`Unknown /workflow argument "${raw.trim()}". Use /workflow, /workflow enable, /workflow disable or /workflow improve.`,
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

			const from = state;
			const record = readIterationRecord(recordPath(ctx));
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
				const resume = resolveResumeState(ctx);
				return text(
					`[workflow] disabled in this session. Nothing governs here; /workflow enable resumes in ${resume}.`,
				);
			}
			const effective = repair ? REPAIR_STATE : state;
			const record = readIterationRecord(recordPath(ctx));
			const holder = !record
				? "free"
				: record.sessionId === me
					? `held by this session in ${record.state} (iteration ${record.iterationId})`
					: `held by session ${shortId(record.sessionId)} in ${record.state} (iteration ${record.iterationId})`;
			const head = `[workflow] ${label(effective, { repair })} · record: ${holder}${blockedBy ? " · blocked" : ""}`;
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
			"Propose a shell command for human approval. State the exact command, what it does, and why it cannot modify anything out of scope. The human approves or denies with one keypress; denied commands are not run. Output is truncated to 50KB / 2000 lines.",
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

			if (policy(state).shell === "free") {
				return text(
					`Shell is free in ${state}: use bash directly. ${GATED_SHELL_TOOL} is for read-only states.`,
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
