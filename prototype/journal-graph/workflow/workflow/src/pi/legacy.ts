/**
 * Reads what the plugin stored before December 2026, so that an iteration opened by that version
 * goes on. Delete this file, and its two uses in `extension.ts`, once no such session is left.
 *
 * Then: `IDLE` came before `S1`, repair was the state `S8`, a quick pass built in `S4`, and a stuck
 * plan led to `S1` with the iteration still open.
 */

import { readFileSync } from "node:fs";
import type { Place, SessionState } from "../harness/session.ts";
import { eachScope, newSession } from "../harness/session.ts";
import { SCOPES, type Scope } from "../workflow/scopes.ts";
import { STATE_TABLE, type State } from "../workflow/states.ts";
import type { FileEntry } from "./session-entry.ts";

const OLD_STATE_ENTRY = "workflow-state";
const OLD_TOOLS_ENTRY = "workflow-tools";

/** The old stored file also held the owner's state, and that one counted. */
function ownedIteration(file: string, sessionId: string): { id: number; state: unknown } | null {
	try {
		const { iteration } = JSON.parse(readFileSync(file, "utf8")) as {
			iteration?: { iterationId?: number; sessionId?: string; state?: unknown } | null;
		};
		if (iteration?.sessionId !== sessionId || !iteration.iterationId) return null;
		return { id: iteration.iterationId, state: iteration.state };
	} catch {
		return null;
	}
}

export function placeFrom(old: unknown, iteration: number | null): Place {
	const known = (["S2", "S3", "S4", "S5", "S6", "S7"] as const).find((state) => state === old);
	let state: State = known ?? "S1";
	// Still open in `S7`: that version crashed while it completed the iteration. `S6` completes it.
	if (iteration !== null && STATE_TABLE[state].iteration === "never") state = state === "S7" ? "S6" : "S2";
	if (iteration === null && STATE_TABLE[state].iteration === "always") state = state === "S4" ? "S4Q" : "S1";
	return { state, iteration };
}

export function legacySession(
	entries: readonly FileEntry[],
	sessionId: string,
	stored: Record<Scope, string>,
	forked: boolean,
): SessionState | null {
	const session = newSession();
	const last: Partial<Record<Scope, unknown>> = {};
	let found = false;
	for (const entry of entries) {
		if (entry.type !== "custom" || entry.customType !== OLD_STATE_ENTRY) continue;
		const data = entry.data as { scope?: Scope; state?: unknown; current?: Scope } | undefined;
		if (!data) continue;
		const scope = data.scope === "workflow" ? "workflow" : "project";
		last[scope] = data.state;
		session.current = data.current === "workflow" || data.current === "project" ? data.current : scope;
		found = true;
	}
	if (!found) return null;
	const own = eachScope((scope) => ownedIteration(stored[scope], sessionId));
	// A fork copies the entries of the session it came from. It is a new session unless it has worked since.
	if (forked && SCOPES.every((scope) => own[scope] === null)) return null;
	for (const scope of SCOPES) {
		const owned = own[scope];
		session.places[scope] = placeFrom(owned?.state ?? last[scope], owned?.id ?? null);
	}
	return session;
}

export function legacyTools(entries: readonly FileEntry[]): string[] | null {
	const entry = entries.findLast((each) => each.type === "custom" && each.customType === OLD_TOOLS_ENTRY);
	const tools = (entry?.data as { tools?: unknown } | undefined)?.tools;
	return Array.isArray(tools) && tools.length > 0 && tools.every((tool) => typeof tool === "string") ? tools : null;
}
