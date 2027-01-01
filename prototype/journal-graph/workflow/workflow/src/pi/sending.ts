/**
 * SPEC: interface.md, The key for `/proceed`. Sends the human's text as a user message, and tells when the
 * message no longer waits for its turn.
 *
 * `pi.sendUserMessage()` says nothing about what becomes of a message, and not every message starts a turn:
 * another extension can take it, or no model is there. The session's own `prompt()` does say so, so the
 * plugin listens there. See `GOTCHAS.md`.
 */

import { AgentSession, type ExtensionAPI, type PromptOptions } from "@earendil-works/pi-coding-agent";

type Settled = () => void;
/** The message the plugin is about to hand over. It outlives the plugin, which `/reload` loads anew. */
interface Handover {
	settled: Settled | null;
}

const HANDOVER = Symbol.for("pi-workflow.handover");
const SETTLED = Symbol("settled");

/** Lets every session of this pi process report on the messages of the plugin. Once per process. */
function handover(): Handover {
	const sessions = AgentSession.prototype as AgentSession & { [HANDOVER]?: Handover };
	if (sessions[HANDOVER]) return sessions[HANDOVER];
	const next: Handover = { settled: null };
	const original = sessions.prompt;
	sessions.prompt = function (text: string, options?: PromptOptions & { [SETTLED]?: Settled }) {
		// pi sometimes puts a message off, and then calls this again with the same options.
		const settled = next.settled ?? options?.[SETTLED];
		next.settled = null;
		if (!settled) return original.call(this, text, options);
		const preflightResult: PromptOptions["preflightResult"] = (result) => {
			settled();
			options?.preflightResult?.(result);
		};
		const run = original.call(this, text, { ...options, [SETTLED]: settled, preflightResult } as PromptOptions);
		run.catch(settled);
		return run;
	};
	sessions[HANDOVER] = next;
	return next;
}

/** `settled` runs when the turn of the message starts, or when it is certain that none does. */
export function sendText(pi: ExtensionAPI, text: string, settled: Settled): void {
	const next = handover();
	next.settled = settled;
	pi.sendUserMessage(text);
	if (next.settled === null) return;
	// pi has not come by `prompt()`, so nobody will ever tell.
	next.settled = null;
	settled();
}
