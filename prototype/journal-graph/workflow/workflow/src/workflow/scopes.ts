/** SPEC: workflow.md, Scopes. The two tracks a project is maintained in. */

export const SCOPES = ["project", "workflow"] as const;
export type Scope = (typeof SCOPES)[number];

/** Each scope's root, relative to the project root. */
export const SCOPE_ROOTS: Record<Scope, string> = { project: ".", workflow: "workflow/" };

/** The folder of each spec set, relative to the scope's root. */
export const SPEC_SETS: Record<Scope, readonly [string, ...string[]]> = {
	project: ["specs/"],
	workflow: ["workflow/specs/", "spec-of-specs/specs/"],
};

/** A new session starts with this scope current. */
export const FIRST_SCOPE: Scope = "project";

export function otherScope(scope: Scope): Scope {
	return scope === "project" ? "workflow" : "project";
}
