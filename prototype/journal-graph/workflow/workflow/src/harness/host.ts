/**
 * SPEC: interface.md, Context. The host is the coding agent a harness implementation plugs into. What
 * the harness's texts say about it stands here, so that the harness itself knows no host.
 */

import type { HarnessId } from "../artifacts/stored-iteration.ts";
import type { State } from "../workflow/states.ts";

export interface Host {
	id: HarnessId;
	/** "pi", "Claude Code" */
	name: string;
	/** The host's command that reloads plugins: "/reload", "/reload-plugins". */
	reload: string;
	/** What the state section says about the shell where the shell needs approval. */
	shellLines: readonly string[];
	/** Rules the host's own spec file adds to a state's rules in the state section. */
	stateRules?: Partial<Record<State, readonly string[]>>;
}

/** Every harness by the name the human knows, also the ones that do not run here. */
export const HARNESS_NAMES: Record<HarnessId, string> = { pi: "pi", claude: "Claude Code" };
