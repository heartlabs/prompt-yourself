/** SPEC: interface.md, The `S7` selector. What the selector asks and which event each choice fires. */

import { otherScope, type Scope } from "../workflow/scopes.ts";
import { stateLabel } from "../workflow/states.ts";
import type { FiredEvent } from "./events.ts";
import { BACK_TO_ALIGNING } from "./triggers.ts";

export function selectorFor(scope: Scope): { title: string; choices: { label: string; event: FiredEvent }[] } {
	const other = otherScope(scope);
	return {
		title: `${stateLabel("S7")}, ${scope} scope: reflect on the iteration. What worked, what should change?`,
		choices: [
			{ label: BACK_TO_ALIGNING, event: "human: done reflecting" },
			{
				label: `switch to the ${other} scope`,
				event: other === "workflow" ? "human: work on the workflow" : "human: work on the project",
			},
		],
	};
}
