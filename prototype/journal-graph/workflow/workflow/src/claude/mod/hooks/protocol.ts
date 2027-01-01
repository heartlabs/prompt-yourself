/**
 * What the mod and its helper process (`src/claude/host.ts`) say to each other. Types only: the mod may
 * import nothing outside its own folder, and the helper imports them from here.
 */

/** What lives in the memory of one Claude Code process and nowhere on disk. The mod keeps it, the helper changes it. */
export interface Memory {
	/** The human turned the workflow off in this process. */
	off: boolean;
	/** The cause when the session is in repair mode, empty when the human entered it; null otherwise. */
	repair: string | null;
	/** Set while `human: go to owner` takes the human to another session. */
	arrival: { sessionId: string; scope: "project" | "workflow"; id: number } | null;
}

export interface ToolCall {
	tool: string;
	input: Record<string, unknown>;
	/** Claude Code's own word that the tool only reads with this input. */
	isReadOnly: boolean;
}

export type Question =
	/** How things stand; also notices what the harness cannot interpret. */
	| { kind: "look" }
	/** The human typed `/proceed` or `/workflow`. */
	| { kind: "command"; name: "proceed" | "workflow"; args: string }
	/** The human picked a choice of the `S7` selector. */
	| { kind: "choose"; event: string }
	/** The agent called `workflow_advance`. */
	| { kind: "advance"; state: string }
	| { kind: "judge"; call: ToolCall }
	/** The rows of the conversation now, and those that a rewind would keep. */
	| { kind: "rewind"; known: readonly string[]; kept: readonly string[] };

export interface Request {
	cwd: string;
	sessionId: string;
	/** Claude Code's own record of the session; empty when it named none. */
	transcript: string;
	/** Where the state of every Claude session is stored. */
	dataDir: string;
	memory: Memory;
	turnRuns: boolean;
	backgroundWork: boolean;
	/** The id of the conversation's last row; null in an empty conversation. */
	lastRow: string | null;
	question: Question;
}

/** How the session stands after the question. */
export interface View {
	/** A state, or `repair`. */
	mode: string;
	/** Whether a typed message reaches the agent. */
	chat: boolean;
	badge: { text: string; colour: string };
	/** The state section, which `workflow_state` returns as well. */
	section: string;
	/** The `S7` selector, where the state has one. */
	selector: { title: string; choices: readonly { label: string; event: string }[] } | null;
	/** The stored open iterations, one file per scope: another session may change them. */
	stored: readonly string[];
}

export interface Verdict {
	/** `none`: the workflow is off, and Claude Code's own rules decide. */
	decision: "allow" | "ask" | "deny" | "none";
	reason: string;
}

export interface Notice {
	text: string;
	tone: "warning" | "error";
}

export interface Reply {
	memory: Memory;
	/** Null while the workflow is off. */
	view: View | null;
	/** The transition message, when an event took effect or the harness entered repair mode. */
	message: string | null;
	/** For the human alone. */
	notices: readonly Notice[];
	/** The event leads to a state whose next step is the agent's. */
	startsTurn: boolean;
	/** `/workflow` alone: the report. */
	report: string | null;
	/** The session to take the human to. */
	travel: string | null;
	/** What `workflow_advance` answers the agent. */
	answer: { text: string; isError: boolean } | null;
	/** What takes the place of the conversation, when the event resets the model context. */
	reset: string | null;
	verdict: Verdict | null;
	/** Why a rewind is refused; null when it may go on. */
	refusal: string | null;
}
