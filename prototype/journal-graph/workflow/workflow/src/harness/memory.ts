/**
 * SPEC: harness.md, Repair mode; interface.md, Turning the workflow off. What lives in the memory of
 * one host process and nowhere on disk, so that a restart always ends it.
 */

import type { Scope } from "../workflow/scopes.ts";

export interface Memory {
	/** The human turned the workflow off in this process. */
	off: boolean;
	/** Sessions in repair mode, with the cause; empty when the human entered it. */
	repair: Map<string, string>;
	/** Set while `human: go to owner` takes the human to another session. */
	arrival: { sessionId: string; scope: Scope; id: number } | null;
}

export function newMemory(): Memory {
	return { off: false, repair: new Map(), arrival: null };
}

/**
 * pi creates the plugin anew for every session it opens, and evaluates the module again at times
 * nobody asked for. The global registry is the one place that lasts exactly as long as the process.
 */
const KEY = Symbol.for("pi-workflow.memory");

export function processMemory(): Memory {
	const registry = globalThis as { [KEY]?: Memory };
	registry[KEY] ??= newMemory();
	return registry[KEY];
}
