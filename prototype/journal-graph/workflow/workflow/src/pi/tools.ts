/** SPEC: harness.md, What the agent sees, Event input and Shell approval. The tools of the plugin. */

import {
	type AgentToolResult,
	createLocalBashOperations,
	DEFAULT_MAX_BYTES,
	DEFAULT_MAX_LINES,
	type ExtensionAPI,
	type ExtensionContext,
	formatSize,
	getAgentDir,
	SettingsManager,
	truncateTail,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { ADVANCE_TOOL, APPROVED_SHELL, READ_TOOLS, STATE_TOOL } from "../harness/permissions.ts";
import { FIRING_TEXT, SHELL_TEXT } from "../harness/spec-text.generated.ts";
import { askHuman } from "./approval.ts";

export interface ToolActions {
	/** Fires the agent event a destination stands for, and says what came of it. */
	advance(state: string, ctx: ExtensionContext): { text: string; isError: boolean };
	/** The information of the state section. */
	report(ctx: ExtensionContext): string;
}

export function registerTools(pi: ExtensionAPI, actions: ToolActions): void {
	pi.registerTool({
		name: ADVANCE_TOOL,
		label: "Workflow advance",
		description:
			`Move the workflow on to another state. The latest workflow section in the conversation names the states you can go to from here and the gate each step has to pass. ${FIRING_TEXT.join(" ")}`,
		promptSnippet: "Move the workflow on to another state",
		parameters: Type.Object({
			state: Type.String({ description: "The state to go to, for example S4" }),
		}),
		defaultActive: false,
		// pi checks the calls of one message together and then runs them at once. One by one, a call after
		// this one is checked in the state this one leads to.
		executionMode: "sequential",
		execute: async (_id, params, _signal, _update, ctx) => {
			const { text, isError } = actions.advance(params.state, ctx);
			return result(text, isError);
		},
	});

	pi.registerTool({
		name: STATE_TOOL,
		label: "Workflow state",
		description: "Show the workflow's current state, what it allows and when to move on, for both scopes.",
		promptSnippet: "Show the current workflow state and its rules",
		parameters: Type.Object({}),
		defaultActive: false,
		execute: async (_id, _params, _signal, _update, ctx) => result(actions.report(ctx)),
	});

	pi.registerTool({
		name: APPROVED_SHELL,
		label: "Shell with approval",
		description: [
			`Run one shell command after the human approves it. ${READ_TOOLS.join(", ")} need no approval.`,
			...SHELL_TEXT.map((rule) => `- ${rule}`),
		].join("\n"),
		promptSnippet: "Run one shell command after the human approves it",
		parameters: Type.Object({
			command: Type.String({ description: "The exact shell command" }),
			purpose: Type.String({ description: "What the command does" }),
			why_safe: Type.String({
				description: "Why the command cannot modify anything outside what the current state allows",
			}),
		}),
		defaultActive: false,
		execute: async (_id, params, signal, _update, ctx) => {
			if (!ctx.hasUI) return result("Nobody can approve a command here, because pi shows no dialog. It did not run.", true);
			const answer = await askHuman(
				ctx,
				{
					title: "The agent asks to run a shell command",
					facts: [
						["Command", params.command],
						["Does", params.purpose],
						["Cannot modify anything, because", params.why_safe],
					],
				},
				signal,
			);
			if (answer === "none") return result("The request was interrupted before the human answered. The command did not run.", true);
			if (answer === "no") return result("The human denied the command. It did not run.");
			return run(params.command, ctx, signal);
		},
	});
}

/** pi's own `bash` tool is inactive exactly where this one is needed, so the shell runs directly. */
async function run(command: string, ctx: ExtensionContext, signal: AbortSignal | undefined): Promise<AgentToolResult<unknown>> {
	const chunks: Buffer[] = [];
	let code: number | null = null;
	try {
		// pi's own way to run a shell, with the human's shell settings. An interrupt ends every process the command has started.
		const settings = SettingsManager.create(ctx.cwd, getAgentDir(), { projectTrusted: ctx.isProjectTrusted() });
		const shellPath = settings.getShellPath();
		const prefix = settings.getShellCommandPrefix();
		const shell = createLocalBashOperations(shellPath ? { shellPath } : {});
		const options = { onData: (data: Buffer) => void chunks.push(data), ...(signal ? { signal } : {}) };
		code = (await shell.exec(prefix ? `${prefix}\n${command}` : command, ctx.cwd, options)).exitCode;
	} catch (error) {
		chunks.push(Buffer.from(`\n[${signal?.aborted ? "Interrupted" : error instanceof Error ? error.message : error}.]`));
	}
	const output = Buffer.concat(chunks).toString("utf8").trimEnd() || "(no output)";
	const cut = truncateTail(output, { maxLines: DEFAULT_MAX_LINES, maxBytes: DEFAULT_MAX_BYTES });
	const notes = [
		cut.truncated
			? `[Only the last ${cut.outputLines} of ${cut.totalLines} lines, ${formatSize(cut.outputBytes)} of ${formatSize(cut.totalBytes)}.]`
			: "",
		code === 0 || code === null ? "" : `[Exit code ${code}.]`,
	].filter(Boolean);
	return result([cut.content, ...notes].join("\n\n"), code !== 0);
}

function result(text: string, isError = false): AgentToolResult<unknown> {
	return { content: [{ type: "text", text }], details: undefined, ...(isError ? { isError } : {}) };
}
