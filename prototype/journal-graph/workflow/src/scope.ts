/**
 * A scope is the unit of the workflow: a name plus a root directory.
 *
 * SPEC: ../../specs/workflow-scopes.md
 *
 * Pure: no pi imports, no disk access. Every artifact path a state owns is derived
 * from the scope root here, so the rest of the plugin never spells a path itself.
 *
 * `workflow/` belongs to the workflow scope. The project scope's root contains it,
 * so its edit permission subtracts it explicitly — that boundary is the whole point
 * of having a second scope.
 */

import { join } from "node:path";

export type Scope = "project" | "workflow";

export const SCOPES: readonly Scope[] = ["project", "workflow"];
export const DEFAULT_SCOPE: Scope = "project";
/** The scope whose root is the plugin itself; the project scope may not edit it. */
const PLUGIN_SCOPE: Scope = "workflow";

export function isScope(value: unknown): value is Scope {
	return typeof value === "string" && (SCOPES as readonly string[]).includes(value);
}

/** The scope's root. The workflow scope is a virtual root inside the project. */
export function rootOf(cwd: string, scope: Scope): string {
	return scope === PLUGIN_SCOPE ? join(cwd, PLUGIN_SCOPE) : cwd;
}

/** The directory a scope's specs live in: `.md` files directly inside it, nothing else. */
export function specsDirOf(cwd: string, scope: Scope): string {
	return join(rootOf(cwd, scope), "specs");
}

/** The one plan file of a scope. */
export function planFileOf(cwd: string, scope: Scope): string {
	return join(rootOf(cwd, scope), "PLAN.md");
}

/** Where a scope's finished plans go. */
export function archiveDirOf(cwd: string, scope: Scope): string {
	return join(rootOf(cwd, scope), "archive");
}

/**
 * The empty-plan template. Not scoped: it is part of the plugin definition, not of
 * any project, and both scopes start from it.
 */
export function templateFileOf(cwd: string): string {
	return join(cwd, PLUGIN_SCOPE, "templates", "PLAN.md");
}

/** `abs` is inside `root` (or is `root` itself). */
export function within(root: string, abs: string): boolean {
	if (abs === root) return true;
	return abs.startsWith(root.endsWith("/") ? root : `${root}/`);
}

/**
 * Whether the current scope may modify `abs` with its edit tools. `false` means the
 * `tool_call` guard refuses the call; the free shell of `S4`/`S8` is not covered.
 */
export function editableInScope(cwd: string, scope: Scope, abs: string): boolean {
	if (!within(rootOf(cwd, scope), abs)) return false;
	if (scope === DEFAULT_SCOPE && within(rootOf(cwd, PLUGIN_SCOPE), abs)) return false;
	return true;
}

/** The badge word that marks a scope, or `null` for the unmarked default. */
export function scopeMarker(scope: Scope): string | null {
	return scope === DEFAULT_SCOPE ? null : "WORKFLOW";
}
