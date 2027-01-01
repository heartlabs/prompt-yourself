/**
 * The mod's one way to the harness: a question goes to a helper process, and the answer changes what the
 * mod remembers. A question that fails rejects, and every guard then refuses in its `.catch`.
 */

import type { EngineInterface } from 'claude-code'
import { live } from './live'
import type { Question, Reply, Request } from './protocol'

const TIMEOUT_MS = 10_000

/** One after the other, so an answer never describes a session that another one has just changed. */
export function ask($: EngineInterface, question: Question): Promise<Reply> {
	const answered = live.queue.then(() => put($, question))
	live.queue = answered.catch(() => undefined)
	return answered
}

async function put($: EngineInterface, question: Question): Promise<Reply> {
	const sessionId = await $.session.id()
	const [cwd, info, env, last, work] = await Promise.all([
		$.session.root(),
		$.session.info(),
		$.process.hookEnv(),
		$.session.messages({ last: 1 }),
		hasBackgroundWork($),
	])
	const dataDir = env.CLAUDE_PLUGIN_DATA
	if (!dataDir) throw new Error('Claude Code names no data folder for the mod')
	const request: Request = {
		cwd,
		sessionId,
		transcript: info.transcriptPath ?? '',
		dataDir,
		memory: { off: live.off, repair: live.repair.get(sessionId) ?? null, arrival: live.arrival },
		turnRuns: live.turnRuns || live.sending || live.compacting || live.restarts.has(sessionId),
		backgroundWork: work,
		lastRow: (Array.isArray(last) && last.at(-1)?.uuid) || null,
		question,
	}
	const ran = await $.process.run(['node', `${$.plugin.root}/../host.ts`], {
		cwd,
		stdin: JSON.stringify(request),
		timeoutMs: TIMEOUT_MS,
	})
	if (ran.exitCode !== 0) throw new Error(`the workflow's helper failed: ${lastLine(ran.stderr)}`)
	const reply = JSON.parse(ran.stdout) as Reply
	live.off = reply.memory.off
	live.arrival = reply.memory.arrival
	if (reply.memory.repair === null) live.repair.delete(sessionId)
	else live.repair.set(sessionId, reply.memory.repair)
	live.session = sessionId
	live.view = reply.view
	return reply
}

async function hasBackgroundWork($: EngineInterface): Promise<boolean> {
	if (live.tasks.size > 0) return true
	const agents = await $.agent.list()
	return agents.some(({ status }) => status === 'pending' || status === 'running' || status === 'waiting')
}

function lastLine(text: string): string {
	return text.trim().split('\n').at(-1) || 'it wrote no reason'
}

export function reasonOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error)
}
