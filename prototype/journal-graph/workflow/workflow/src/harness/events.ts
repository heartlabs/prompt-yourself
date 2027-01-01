/** SPEC: harness.md, Session events. The events that act on the session, and every event at once. */

import type { Scope } from "../workflow/scopes.ts";
import type { TransitionEvent } from "../workflow/transitions.ts";

/** The scope an event makes current; the other session events have their own handling. */
export const SESSION_EVENTS = {
	"human: work on the workflow": "workflow",
	"human: work on the project": "project",
	"human: go to owner": null,
	"human: repair": null,
	"harness: repair": null,
} as const satisfies Record<string, Scope | null>;
export type SessionEvent = keyof typeof SESSION_EVENTS;

/**
 * SPEC: interface.md, Turning the workflow off. These are no events: they act on the harness itself, so
 * no rule about events, such as the refusals of repair mode, holds for them.
 */
export const PLUGIN_COMMANDS = ["workflow off", "workflow on"] as const;
export type PluginCommand = (typeof PLUGIN_COMMANDS)[number];

export function isPluginCommand(input: FiredEvent | PluginCommand): input is PluginCommand {
	return (PLUGIN_COMMANDS as readonly string[]).includes(input);
}

/** Every event an actor can fire. The harness fires `harness: repair` itself. */
export type FiredEvent = TransitionEvent | Exclude<SessionEvent, "harness: repair">;
