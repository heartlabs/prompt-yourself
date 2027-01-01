/**
 * SPEC: workflow.md, States; harness.md, Shell approval and Repair mode; pi-plugin.md, The tools pi
 * provides. Which tools the agent sees, and which calls the harness refuses.
 */

import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PLAN, type ScopePaths } from "../artifacts/paths.ts";
import { type State, STATE_TABLE, stateLabel } from "../workflow/states.ts";

export const ADVANCE_TOOL = "workflow_advance";
export const STATE_TOOL = "workflow_state";
export const APPROVED_SHELL = "bash_approved";

export const WRITE_TOOLS: readonly string[] = ["edit", "write"];
export const FREE_SHELLS: readonly string[] = ["bash", "powershell"];
/** The native read-only tools that stand in for the shell. */
export const READ_TOOLS: readonly string[] = ["read", "grep", "find", "ls"];
export const OWN_TOOLS: readonly string[] = [ADVANCE_TOOL, STATE_TOOL, APPROVED_SHELL];

/** The tools whose availability the workflow decides. It never touches any other tool. */
const GOVERNED: readonly string[] = [...WRITE_TOOLS, ...FREE_SHELLS, ...READ_TOOLS, ...OWN_TOOLS];

/** What the agent stands in: a state, or repair mode, which is not a state. */
export type Mode = State | "repair";

function files(mode: Mode): "none" | "specs" | "plan" | "any" {
	return mode === "repair" ? "any" : STATE_TABLE[mode].files;
}

/** The harness's shell tool is free only where the agent has full write access. */
export function hasFreeShell(mode: Mode): boolean {
	return files(mode) === "any";
}

/**
 * The tools the agent sees while the workflow is on: the same in every state, so that the provider's
 * cache holds. `refuseCall` disables them. `active` is what pi has now, `configured` what the human
 * configured.
 */
export function toolsFor(active: readonly string[], configured: readonly string[]): string[] {
	const theirs = [...WRITE_TOOLS, ...FREE_SHELLS].filter((tool) => configured.includes(tool));
	return [...new Set([...active.filter((tool) => !GOVERNED.includes(tool)), ...OWN_TOOLS, ...READ_TOOLS, ...theirs])];
}

/**
 * The tools that come back when the workflow is turned off: of those the workflow governs, exactly
 * the ones the human configured. Another extension's tool stays as that extension has it now.
 */
export function toolsWithoutWorkflow(active: readonly string[], configured: readonly string[]): string[] {
	return [
		...active.filter((tool) => !GOVERNED.includes(tool)),
		...configured.filter((tool) => GOVERNED.includes(tool)),
	];
}

/** What pi tells about a tool. A missing hint means, as in MCP, that the tool may modify something. */
export interface ToolFacts {
	name: string;
	annotations?: { readOnlyHint?: boolean } | undefined;
	/** Set on a tool that only calls other tools, each of which is checked itself. */
	reachesTools?: unknown;
}

/** Whether a tool the harness does not know may modify a file where the agent must not. */
export function mayWrite(mode: Mode, tool: ToolFacts): boolean {
	return !hasFreeShell(mode) && !GOVERNED.includes(tool.name) && !tool.reachesTools && tool.annotations?.readOnlyHint !== true;
}

/** Why the harness refuses a tool call, or null when the call may run. */
export function refuseCall(
	mode: Mode,
	tool: string,
	input: Record<string, unknown>,
	paths: ScopePaths,
	cwd: string,
): string | null {
	if (mode === "repair") return null;
	const here = stateLabel(mode);
	if (!STATE_TABLE[mode].agentActs) return `${here}: the agent MUST NOT act here. Stop; the human moves the workflow on.`;
	if (tool === APPROVED_SHELL && hasFreeShell(mode)) {
		return `${here}: the shell is free here, use bash.`;
	}
	if (hasFreeShell(mode)) return null;
	if (FREE_SHELLS.includes(tool)) {
		return `${here}: ${tool} is not available here. Use ${READ_TOOLS.join(", ")}, or ask the human with ${APPROVED_SHELL}.`;
	}
	if (!WRITE_TOOLS.includes(tool)) return null;
	if (files(mode) === "none") return `${here}: the agent MUST NOT modify any file here.`;

	const target = typeof input.path === "string" ? input.path : null;
	if (target && files(mode) === "specs" && isSpec(writtenFile(cwd, target), paths)) {
		return empties(tool, input, writtenFile(cwd, target)) ? `${here}: the agent MUST NOT delete a spec, and this would leave ${target} empty.` : null;
	}
	if (target && files(mode) === "plan" && writtenFile(cwd, target) === join(realPath(paths.root), PLAN)) return null;
	const allowed = files(mode) === "specs" ? `.md files directly under ${paths.specs.join(" or ")}` : paths.plan;
	return `${here}: the agent MUST NOT modify ${target ?? "this file"}; it may modify only ${allowed}.`;
}

/** Whether a call leaves nothing of a file that is there. */
function empties(tool: string, input: Record<string, unknown>, file: string): boolean {
	if (!existsSync(file)) return false;
	const size = (text: unknown) => String(text ?? "").replace(/\s/g, "").length;
	if (tool === "write") return size(input.content) === 0;
	const edits = (Array.isArray(input.edits) ? input.edits : [input]) as { oldText?: unknown; newText?: unknown }[];
	const sum = (sizes: number[]) => sizes.reduce((total, each) => total + each, 0);
	const written = sum(edits.map(({ newText }) => size(newText)));
	// By size, because pi also accepts an old text that differs from the file in spaces or quotes.
	return written === 0 && sum(edits.map(({ oldText }) => size(oldText))) >= size(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
}

function isSpec(file: string, paths: ScopePaths): boolean {
	return extname(file) === ".md" && paths.specs.some((folder) => dirname(file) === realPath(folder));
}

/** The file a write tool would write: the path read as pi's tools read it, every link followed. */
export function writtenFile(cwd: string, path: string): string {
	let named = path.replace(UNICODE_SPACES, " ").replace(/^@/, "");
	if (named === "~" || named.startsWith("~/")) named = join(homedir(), named.slice(1));
	else if (named.startsWith("file://")) named = fileURLToPath(named);
	return realPath(isAbsolute(named) ? named : resolve(cwd, named));
}

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/** Every link followed, also for a file that does not exist yet and for a dangling link. */
function realPath(path: string, depth = 0): string {
	const absolute = resolve(path);
	const parent = dirname(absolute);
	if (parent === absolute || depth > 40) return absolute;
	if (existsSync(absolute)) return realpathSync.native(absolute);
	if (lstatSync(absolute, { throwIfNoEntry: false })?.isSymbolicLink()) {
		return realPath(resolve(parent, readlinkSync(absolute)), depth + 1);
	}
	return join(realPath(parent, depth + 1), basename(absolute));
}
