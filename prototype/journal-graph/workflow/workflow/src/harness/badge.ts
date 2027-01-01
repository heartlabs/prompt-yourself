/** SPEC: interface.md, The badge. What the badge says and in which colour; each host draws it its own way. */

import type { Scope } from "../workflow/scopes.ts";
import { type State, STATE_TABLE } from "../workflow/states.ts";
import type { Mode } from "./permissions.ts";

/**
 * Fixed colours, because a theme may give two of its colour names the same value, as pi's default
 * theme does. All are readable on a dark and on a light background.
 */
export const STATE_COLOURS = {
	S1: "#3b82f6",
	S2: "#0891a5",
	S3: "#a855f7",
	S4: "#2e9e4f",
	S5: "#d946a0",
	S4Q: "#8a8f12",
	S6: "#d97706",
	S7: "#808790",
} as const satisfies Record<State, string>;

/** Repair mode and a blocked session. */
export const ERROR_COLOUR = "#e5342b";

export interface Badge {
	text: string;
	colour: (typeof STATE_COLOURS)[State] | typeof ERROR_COLOUR;
}

export function badgeFor(mode: Mode, scope: Scope, blocked: boolean): Badge {
	if (mode === "repair") return { text: "REPAIR", colour: ERROR_COLOUR };
	const marker = scope === "workflow" ? " · WORKFLOW" : "";
	return {
		text: `${mode} (${STATE_TABLE[mode].name}${marker})`,
		colour: blocked ? ERROR_COLOUR : STATE_COLOURS[mode],
	};
}
