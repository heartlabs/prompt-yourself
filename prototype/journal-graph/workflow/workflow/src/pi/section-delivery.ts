/**
 * SPEC: harness.md, What the agent sees and A focused model context. Puts the state section into the
 * conversation, as a message of its own. The system prompt stays as it is, because a change there makes
 * the model read everything again: see `CACHE.md`.
 *
 * The latest section in the conversation is the one that counts. A new one follows when it has changed,
 * and when a compaction or a reset has taken the old one away.
 */

import { type BoundaryContextPreview, type MessageRenderer, prepareBranchEntries, type SessionBeforeCompactEvent, type SessionBoundaryDraft, type SessionEntry } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";

export const SECTION_TYPE = "workflow-section";
export const RESET_TYPE = "workflow-reset";

type ProjectedSessionEntry = BoundaryContextPreview["contextEntries"][number];
type Compaction = SessionBeforeCompactEvent["preparation"];

interface Row {
	role: string;
	customType?: string;
	content?: unknown;
}

const isSection = (row: Row) => row.role === "custom" && row.customType === SECTION_TYPE;
const isReset = (row: Row) => row.role === "custom" && row.customType === RESET_TYPE;

/** Marked, so that the model sees where the section ends. */
function textOf(section: string): string {
	return `<workflow>\nThis workflow section replaces every earlier one.\n\n${section}\n</workflow>`;
}

/** Whether the model reads this section in these messages as the latest one. */
export function carries(messages: readonly unknown[], section: string): boolean {
	return (messages as readonly Row[]).findLast(isSection)?.content === textOf(section);
}

export function sectionMessage(section: string) {
	return { customType: SECTION_TYPE, content: textOf(section), display: true };
}

/** The messages of one request with the section at their end. */
export function withSection<T>(messages: readonly T[], section: string): T[] {
	return [...messages, { role: "custom", ...sectionMessage(section), timestamp: Date.now() } as T];
}

/** The messages of one request while the workflow is off: undefined when they hold no section anyway. */
export function withoutSections<T>(messages: readonly T[]): T[] | undefined {
	const kept = messages.filter((message) => !isSection(message as Row));
	return kept.length === messages.length ? undefined : kept;
}

/** The roles of the messages that pi lets a plugin edit. */
const EDITABLE: readonly string[] = ["user", "assistant", "toolResult"];

/** pi rejects every entry of a boundary when it rejects one, so an edit it does not take would undo the reset. */
function isEditable({ sourceEntry }: ProjectedSessionEntry): boolean {
	return sourceEntry.type === "custom_message" || (sourceEntry.type === "message" && EDITABLE.includes(sourceEntry.message.role));
}

/**
 * The text in the place of the conversation. Each entry leaves the model context by an edit of its own,
 * because a compaction would also clear the conversation from the human's screen. `sinceReset` takes out
 * what pi lets nobody edit: the human's shell commands, the summary of a compaction or of a branch, and
 * what another extension adds at the same moment, which is not `stored` yet.
 */
export function resetEntries(conversation: readonly ProjectedSessionEntry[], stored: (id: string) => boolean, text: string): SessionBoundaryDraft[] {
	const gone = conversation.filter((entry) => isEditable(entry) && stored(entry.sourceEntry.id) && entry.messages.some(({ role }) => role !== "system"));
	return [
		...gone.map(({ sourceEntry }): SessionBoundaryDraft => ({ type: "context_edit", targetId: sourceEntry.id, replacement: null })),
		{ type: "custom_message", customType: RESET_TYPE, content: text, display: true },
	];
}

/** The messages of one request without those from before the last reset: undefined when there are none. */
export function sinceReset<T>(messages: readonly T[]): T[] | undefined {
	const rows = messages as readonly Row[];
	const reset = rows.findLastIndex(isReset);
	const kept = messages.filter((_, index) => index >= reset || rows[index]!.role === "system");
	return kept.length === messages.length ? undefined : kept;
}

/** Keeps a compaction from bringing back what the last reset has removed: its summary covers what came since. */
export function compactSinceReset(compaction: Compaction): void {
	const { messagesToSummarize, turnPrefixMessages } = compaction;
	const inPrefix = turnPrefixMessages.findLastIndex((message) => isReset(message as Row));
	const inHistory = messagesToSummarize.findLastIndex((message) => isReset(message as Row));
	if (inPrefix < 0 && inHistory < 0) return;
	compaction.previousSummary = undefined;
	compaction.messagesToSummarize = inPrefix < 0 ? messagesToSummarize.slice(inHistory) : [];
	if (inPrefix >= 0) compaction.turnPrefixMessages = turnPrefixMessages.slice(inPrefix);
	// pi closes a summary with the files the agent has read and changed, those of the last summary included.
	const entries = [...compaction.messagesToSummarize, ...compaction.turnPrefixMessages].map((message) => ({ type: "message", message }) as SessionEntry);
	compaction.fileOps = prepareBranchEntries(entries).fileOps;
}

/** One line for the human instead of a long text for the agent; the whole text on demand. */
export const renderText: MessageRenderer = (message, { expanded, outputPad, keyHint }, theme) => {
	const text = String(message.content);
	const title = message.customType === RESET_TYPE ? "Workflow: the agent goes on from the plan" : `${/^# (.*)$/m.exec(text)?.[1] ?? "Workflow"}: rules for the agent`;
	return new Text(theme.fg("dim", expanded ? text : `${title} (${keyHint("app.tools.expand", "to expand")})`), outputPad, 0);
};
