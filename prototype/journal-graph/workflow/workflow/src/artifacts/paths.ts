/** SPEC: artifacts.md. The name and path of every artifact; nothing else spells a path. */

import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { type Scope, SCOPE_ROOTS, SPEC_SETS } from "../workflow/scopes.ts";

/** Paths relative to a scope's root. */
export const PLAN = "PLAN.md";
export const ARCHIVE = "archive";
export const SCRATCH = "spike-scratch";

/** Relative to the project root, for both scopes. */
export const TEMPLATE = "workflow/workflow/templates/PLAN.md";
/** How to write a spec, and how to review one. */
export const SPEC_OF_SPECS = ["workflow/spec-of-specs/specs/spec.md", "workflow/spec-of-specs/specs/spec-review.md"] as const;
export const SPIKE_SPEC = "workflow/workflow/specs/spike-iterations.md";

export const BRIEF_SUFFIX = "-spike.md";

export function archivedPlan(id: number): string {
	return `${ARCHIVE}/PLAN-${id}.md`;
}

export interface ScopePaths {
	/** The project root, for both scopes. */
	project: string;
	root: string;
	/** The folder of each spec set. */
	specs: string[];
	plan: string;
	archive: string;
	scratch: string;
	template: string;
	/** The stored open iteration, outside the repository. */
	stored: string;
}

/** The folder of the stored open iterations. It belongs to no harness, so that every one can reach it. */
export function workflowDir(): string {
	const named = process.env.WORKFLOW_DIR;
	if (!named) return join(homedir(), ".workflow");
	return named === "~" || named.startsWith("~/") ? join(homedir(), named.slice(1)) : resolve(named);
}

/** The name pi gives a project's folder below `<agent-dir>/sessions/`. */
export function projectSlug(cwd: string): string {
	return `--${resolve(cwd).replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
}

export function scopePaths(cwd: string, storeDir: string, scope: Scope): ScopePaths {
	const root = join(cwd, SCOPE_ROOTS[scope]);
	return {
		project: cwd,
		root,
		specs: SPEC_SETS[scope].map((folder) => resolve(root, folder)),
		plan: join(root, PLAN),
		archive: join(root, ARCHIVE),
		scratch: join(root, SCRATCH),
		template: join(cwd, TEMPLATE),
		stored: join(storeDir, `${projectSlug(cwd)}.${scope}.json`),
	};
}
