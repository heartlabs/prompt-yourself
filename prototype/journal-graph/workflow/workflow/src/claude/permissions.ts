/**
 * SPEC: claude-plugin.md, Tools and Permission modes; harness.md, Shell approval. What becomes of one
 * tool call of the agent. The rules on files are the harness's own.
 */

import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { ScopePaths } from "../artifacts/paths.ts";
import { ADVANCE_TOOL, hasFreeShell, type Mode, refuseCall, STATE_TOOL } from "../harness/permissions.ts";
import { stateLabel } from "../workflow/states.ts";
import type { ToolCall, Verdict } from "./mod/hooks/protocol.ts";

export const SHELL = "Bash";
/** Claude Code's own plan mode competes with `S1` to `S3`. */
const PLAN_MODE = "EnterPlanMode";
/** Tools the harness declares read-only, beside those Claude Code or the tool's provider declares so. */
const READ_ONLY: readonly string[] = ["Agent", "TaskStop", "Skill", "WebFetch", "WebSearch"];
const OWN: readonly string[] = [ADVANCE_TOOL, STATE_TOOL];

export function judge(mode: Mode, call: ToolCall, paths: ScopePaths, cwd: string): Verdict {
	if (mode === "repair") return { decision: "allow", reason: "" };
	const here = stateLabel(mode);
	const file = fileCall(call);
	// Claude Code and the harness read any other path differently, so the harness would judge another file.
	if (file && !hasFreeShell(mode) && !isAbsolute(file.input.path)) {
		return { decision: "deny", reason: `${here}: name the file by its absolute path, not \`${file.input.path}\`.` };
	}
	const refusal = refuseCall(mode, file?.tool ?? call.tool, file?.input ?? call.input, paths, cwd);
	if (refusal) return { decision: "deny", reason: refusal };
	if (call.tool === PLAN_MODE) {
		return { decision: "deny", reason: `${here}: ${PLAN_MODE} is disabled, because the workflow has its own states for planning.` };
	}
	// Never "no say" here: the permission mode would then decide.
	if (hasFreeShell(mode) || file || call.isReadOnly || [...OWN, ...READ_ONLY].includes(call.tool)) return { decision: "allow", reason: "" };
	if (call.tool === SHELL) return { decision: "ask", reason: `${here}: Claude Code does not know this command to be read-only.` };
	return { decision: "deny", reason: `${here}: ${call.tool} is disabled here, because it is not declared read-only.` };
}

interface FileCall {
	tool: "write" | "edit";
	input: { path: string } & Record<string, unknown>;
}

/** A call of Claude Code's file tools in the words of the harness, which knows pi's. */
function fileCall({ tool, input }: ToolCall): FileCall | null {
	const path = String(input.file_path ?? "");
	if (tool === "Write") return { tool: "write", input: { path, content: input.content } };
	if (tool !== "Edit") return null;
	const oldText = String(input.old_string ?? "");
	const times = input.replace_all === true && oldText !== "" ? occurrences(path, oldText) : 1;
	return { tool: "edit", input: { path, edits: [{ oldText: oldText.repeat(times), newText: String(input.new_string ?? "").repeat(times) }] } };
}

function occurrences(path: string, text: string): number {
	try {
		return readFileSync(path, "utf8").split(text).length - 1;
	} catch {
		return 1; // A file nobody can read is one the edit cannot change either.
	}
}
