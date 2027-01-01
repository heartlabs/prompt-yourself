/**
 * SPEC: claude-plugin.md. The helper process of the mod in `src/claude/mod`: one question on stdin, one
 * answer on stdout. A mod has no Node, so everything the harness decides and does on disk happens here,
 * with the same code as in pi.
 *
 * It keeps nothing between two questions. An error ends it with a code and an empty stdout, which the mod
 * takes as a failure to decide.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { workflowDir } from "../artifacts/paths.ts";
import { message as textOf } from "../artifacts/stored-iteration.ts";
import { advance } from "../harness/agent-event.ts";
import { badgeFor } from "../harness/badge.ts";
import { type FiredEvent, isPluginCommand } from "../harness/events.ts";
import { Harness, type Outcome } from "../harness/harness.ts";
import type { Host } from "../harness/host.ts";
import type { Memory as HarnessMemory } from "../harness/memory.ts";
import { selectorFor } from "../harness/selector.ts";
import { newSession, type SessionState } from "../harness/session.ts";
import { CLAUDE_TEXT, SHELL_TEXT } from "../harness/spec-text.generated.ts";
import { readCommand, TRIGGERS } from "../harness/triggers.ts";
import { SCOPES } from "../workflow/scopes.ts";
import type { Reply, Request, View } from "./mod/hooks/protocol.ts";
import { judge, SHELL } from "./permissions.ts";
import { readSession, sessionFile, type SessionRecord, writeSession } from "./session-file.ts";

export const CLAUDE_HOST: Host = {
	id: "claude",
	name: "Claude Code",
	reload: "/reload-plugins",
	shellLines: [
		`Shell: \`${SHELL}\` runs a command at once when Claude Code knows the command to be read-only. The human approves every other command, and reads its \`description\`: say there what the command does and why it cannot modify anything outside what this state allows.`,
		...SHELL_TEXT.map((rule) => `- ${rule}`),
	],
	stateRules: { S1: CLAUDE_TEXT.questions, S2: CLAUDE_TEXT.questions },
};

export function answer(request: Request): Reply {
	const { cwd, sessionId, question } = request;
	const file = sessionFile(request.dataDir, sessionId);
	let record: SessionRecord = { state: newSession(), marker: null };
	let problem: string | null = null;
	try {
		record = readSession(file) ?? record;
	} catch (error) {
		problem = textOf(error);
	}
	const memory: HarnessMemory = {
		off: request.memory.off,
		repair: new Map(request.memory.repair === null ? [] : [[sessionId, request.memory.repair]]),
		arrival: request.memory.arrival,
	};
	const harness = new Harness({
		cwd,
		storeDir: workflowDir(),
		sessionId,
		sessionPath: request.transcript,
		session: record.state,
		memory,
		host: CLAUDE_HOST,
		triggers: TRIGGERS,
		save: (state: SessionState) => {
			writeSession(file, { ...record, state });
			record = { ...record, state };
		},
		// Every question reads the record anew, so two processes with one session cannot disagree.
		stored: () => null,
		canOpen: (owner) => owner.sessionPath !== "" && existsSync(owner.sessionPath),
		turnRuns: () => request.turnRuns,
		backgroundWork: () => request.backgroundWork,
		problem,
	});

	const reply: Reply = {
		memory: request.memory,
		view: null,
		message: null,
		notices: [],
		startsTurn: false,
		report: null,
		travel: null,
		answer: null,
		reset: null,
		verdict: null,
		refusal: null,
	};

	const show = (outcome: Outcome) => {
		if (outcome.kind === "travel") {
			memory.arrival = { sessionId: outcome.owner.sessionId, scope: outcome.scope, id: outcome.owner.id };
			reply.travel = outcome.owner.sessionId;
			return;
		}
		if (outcome.kind === "unchanged") {
			reply.notices = [{ text: `${outcome.reason} ${outcome.next}`.trim(), tone: outcome.tone }];
			return;
		}
		reply.message = outcome.message;
		if (outcome.kind === "accepted") {
			reply.startsTurn = outcome.startsTurn;
			if (outcome.note) reply.notices = [{ text: outcome.note, tone: "warning" }];
			// Turning the workflow off or on is no event.
			if (!isPluginCommand(outcome.event)) mark();
		} else {
			reply.notices = [{ text: `\`${outcome.event}\` changed nothing: ${outcome.cause}.`, tone: "error" }];
			mark();
		}
	};

	/** Remembers where in the conversation the latest accepted event stands: a rewind may not pass it. */
	const mark = () => {
		if (problem !== null) return; // Nobody can read the record, so nobody overwrites it.
		try {
			writeSession(file, { ...record, marker: request.lastRow });
			record = { ...record, marker: request.lastRow };
		} catch (error) {
			reply.notices = [...reply.notices, { text: `The place of this event could not be stored: ${textOf(error)}`, tone: "error" }];
		}
	};

	/** Fires `harness: repair` on a condition the harness cannot interpret. */
	const check = (): boolean => {
		const found = harness.check();
		if (found === null) return false;
		reply.message = found;
		mark();
		return true;
	};

	switch (question.kind) {
		case "look": {
			const found = check();
			const arrived = harness.arrive();
			if (arrived !== null) reply.message = arrived;
			if (arrived !== null && !found) mark();
			break;
		}
		case "command": {
			const command = readCommand(question.name, question.args);
			if (command.kind === "fire") show(isPluginCommand(command.event) ? harness.command(command.event) : harness.fire(command.event));
			else if (harness.off) reply.notices = [{ text: `The workflow is off in this ${CLAUDE_HOST.name} instance. \`${TRIGGERS["workflow on"]}\` turns it back on.`, tone: "error" }];
			else if (command.kind === "unknown") reply.notices = [{ text: command.text, tone: "error" }];
			else {
				check();
				reply.report = harness.section();
			}
			break;
		}
		case "choose":
			show(harness.fire(question.event as FiredEvent));
			break;
		case "advance": {
			const { text, isError, message, reset } = advance(harness.off ? null : harness, question.state);
			reply.answer = { text, isError };
			reply.reset = reset;
			reply.message = message;
			if (message !== null) mark();
			break;
		}
		case "judge":
			// The call that uncovers the problem was made in a state nobody can interpret, so nobody can judge it.
			if (check()) {
				reply.verdict = { decision: "deny", reason: `${reply.message} This call did not run. Agree with the human on the repair first.` };
			} else reply.verdict = harness.off ? { decision: "none", reason: "" } : judge(harness.mode, question.call, harness.paths(), cwd);
			break;
		case "rewind":
			if (!harness.off && record.marker !== null && question.known.includes(record.marker) && !question.kept.includes(record.marker)) {
				reply.refusal = "The latest workflow event lies after that point, and it still holds on disk. Rewind to a later message, or go on from here.";
			}
			break;
	}

	reply.memory = { off: memory.off, repair: memory.repair.get(sessionId) ?? null, arrival: memory.arrival };
	reply.view = harness.off ? null : viewOf(harness);
	return reply;
}

function viewOf(harness: Harness): View {
	return {
		mode: harness.mode,
		chat: harness.chat,
		badge: badgeFor(harness.mode, harness.scope, harness.blocked),
		section: harness.section(),
		selector: harness.chat ? null : selectorFor(harness.scope),
		stored: SCOPES.map((scope) => harness.paths(scope).stored),
	};
}

if (import.meta.main) {
	process.stdout.write(JSON.stringify(answer(JSON.parse(readFileSync(0, "utf8")) as Request)));
}
