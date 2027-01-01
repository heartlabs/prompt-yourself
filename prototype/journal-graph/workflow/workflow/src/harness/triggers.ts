/** SPEC: interface.md, Slash commands. Which command, tool call or choice fires which event. */

import type { State } from "../workflow/states.ts";
import type { TransitionEvent } from "../workflow/transitions.ts";
import type { FiredEvent, PluginCommand } from "./events.ts";
import type { Triggers } from "./messages.ts";
import { ADVANCE_TOOL } from "./permissions.ts";

export interface CommandWord {
	word: string;
	event: FiredEvent | PluginCommand;
	description: string;
}

/** `/proceed` with its argument; the empty word is the command alone. */
export const PROCEED: readonly CommandWord[] = [
	{ word: "", event: "human: proceed", description: "Move on to the next state" },
	{ word: "q", event: "human: quick pass", description: "Start a quick pass" },
	{ word: "n", event: "human: abandon", description: "Abandon the current work, back to S1" },
	{ word: "s", event: "human: go to owner", description: "Go to the session that owns the open iteration" },
];

/** `/workflow` with its argument. The command alone fires nothing: it prints the report. Off and on are no events. */
export const WORKFLOW: readonly CommandWord[] = [
	{ word: "improve", event: "human: work on the workflow", description: "Make the workflow scope current" },
	{ word: "project", event: "human: work on the project", description: "Make the project scope current" },
	{ word: "repair", event: "human: repair", description: "Enter repair mode" },
	{ word: "disable", event: "workflow off", description: "Turn the workflow off in this process" },
	{ word: "enable", event: "workflow on", description: "Turn the workflow back on" },
];

/** `workflow_advance` takes a destination state, while the event names a decision. */
export const ADVANCE: Partial<Record<State, TransitionEvent>> = {
	S4: "agent: plan ready",
	S2: "agent: plan stuck",
	S3: "agent: plan wrong",
	S6: "agent: work done",
};

/** The choice of the `S7` selector that fires `human: done reflecting`. */
export const BACK_TO_ALIGNING = "back to aligning";

function commands(name: string, words: readonly CommandWord[]): [string, string][] {
	return words.map(({ word, event }) => [event, word ? `/${name} ${word}` : `/${name}`]);
}

export const TRIGGERS: Triggers = Object.fromEntries([
	...commands("proceed", PROCEED),
	...commands("workflow", WORKFLOW),
	...Object.entries(ADVANCE).map(([state, event]) => [event, `${ADVANCE_TOOL}({ state: "${state}" })`]),
	["human: done reflecting", BACK_TO_ALIGNING],
]) as Triggers;

export type Command =
	| { kind: "fire"; event: FiredEvent | PluginCommand }
	/** `/workflow` alone. */
	| { kind: "report" }
	/** No workflow command. `text` says so, and which ones there are. */
	| { kind: "unknown"; text: string };

/** What a typed `/proceed` or `/workflow` with its arguments means. */
export function readCommand(name: "proceed" | "workflow", args: string): Command {
	const words = name === "proceed" ? PROCEED : WORKFLOW;
	const text = args.trim();
	const word = words.find((candidate) => candidate.word === text);
	if (word) return { kind: "fire", event: word.event };
	if (text === "") return { kind: "report" };
	const known = words.map(({ word }) => (word ? `/${name} ${word}` : `/${name}`)).join(", ");
	return { kind: "unknown", text: `\`/${name} ${text}\` is no workflow command. There are: ${known}.` };
}
