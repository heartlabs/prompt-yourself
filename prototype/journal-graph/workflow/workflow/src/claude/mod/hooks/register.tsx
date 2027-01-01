/**
 * SPEC: claude-plugin.md. The mod: connects Claude Code's events to the harness and shows what the harness
 * answers. It decides nothing about the workflow itself.
 *
 * Claude Code skips a hook that fails, so every hook that guards something refuses in its `.catch`.
 */

import type { EngineInterface, Register, ToolInfo } from 'claude-code'
import { endedTask, startedTask, stoppedTask } from './background'
import { ask, reasonOf } from './helper'
import { draftOfKey, unsendable } from './key'
import { isOn, live, standsBack, takesNoChat } from './live'
import type { Reply } from './protocol'
import { afterTurn, END_TURN, sendPlan, takeReset } from './reset'
import { sendDraft, submitAs } from './send'
import { announce, announceToBoth, forgetSection, look, NO_EVENTS, NOTICE, notify, openSelector, pointToSelector, redraw, REPORT, SELECTOR, sendSection, showNotices, showRest, swallowInput } from './show'
import { WORDS } from './words'

/** How often the badge follows what other sessions do. */
const WATCH_MS = 2000
const OFF_ANSWER = 'The workflow is off. Nothing changed.'
const FAILED = 'The workflow could not decide, so it refuses. `/workflow repair` gives full access for a repair, `/workflow disable` turns the workflow off.'
const REPAIR = { text: 'REPAIR', colour: '#e5342b' }
/** What the human can type in `S7`. */
const OWN_COMMAND = /^\/(proceed|workflow)(\s|$)/
const PLAN_MODE_HINT = 'Plan mode blocks every edit. Type /workflow disable, leave plan mode, then /workflow enable.'

const TOOLS: readonly ToolInfo[] = [
	{
		name: 'workflow_advance',
		description:
			'Move the workflow on to another state. The workflow section in the conversation names the states you can go to from here and the gate each step has to pass. Before you call this, check every SHOULD criterion of that gate.',
		mcp: false,
		isDeferred: false,
		inputSchema: {
			type: 'object',
			properties: { state: { type: 'string', description: 'The state to go to, for example S4' } },
			required: ['state'],
		},
	},
	{
		name: 'workflow_state',
		description: "Show the workflow's current state, what it allows and when to move on, for both scopes.",
		mcp: false,
		isDeferred: false,
		isReadOnly: true,
		inputSchema: { type: 'object', properties: {} },
	},
]

/** Follows other sessions, which can change the stored open iterations, and a change of the session itself. */
async function watch($: EngineInterface): Promise<void> {
	if (!isOn()) return
	const stamps = await Promise.all(
		(live.view?.stored ?? []).map((file) => $.fs.stat(file).then(({ mtimeMs, size }) => `${mtimeMs}/${size}`, () => 'none')),
	)
	const seen = stamps.join(' ')
	if (live.view && live.session === (await $.session.id()) && seen === live.stamps) return
	live.stamps = seen
	await look($)
}

/** For the next request after a tool call: of the agent, and of the subagent that made the call. */
async function sendSections($: EngineInterface, agentId: string | undefined): Promise<void> {
	if (live.turnRuns) await sendSection($)
	if (agentId !== undefined) await sendSection($, agentId)
}

async function warnAboutPlanMode($: EngineInterface): Promise<void> {
	const { value } = await $.state.get({ plugin: 'engine', key: 'mode' })
	if (isOn() && value === 'plan') notify($, PLAN_MODE_HINT)
}

/** `/proceed` and `/workflow`. */
async function typed($: EngineInterface, name: 'proceed' | 'workflow', args: string) {
	const wasOn = isOn()
	const draft = name === 'proceed' ? draftOfKey(args, (await $.prompt.read()).text) : null
	const obstacle = draft !== null && wasOn ? unsendable(draft) : null
	if (obstacle !== null) {
		notify($, `The key did nothing: ${obstacle}, which only Enter can send.`)
		return {}
	}
	let reply: Reply
	try {
		reply = await ask($, { kind: 'command', name, args })
	} catch (error) {
		return withoutHelper($, name, args.trim(), reasonOf(error))
	}
	await showRest($, reply)
	if (wasOn !== isOn()) {
		$.ui.invalidate('tool.list')
		live.sent.clear()
		await warnAboutPlanMode($)
	}
	// Only repair and off work in a running turn, whose next request has to carry the new section.
	if (live.turnRuns) await sendSection($)
	if (reply.message === null) return {}
	if (takesNoChat()) {
		// The agent reads it only after the choice. By then the answer of a command would stand behind the newer state.
		await announceToBoth($, reply.message)
		return {}
	}
	const reachesAgent = live.view !== null && live.view.mode !== 'repair' && live.view.chat
	if (draft !== null && reachesAgent) {
		await sendDraft($, draft)
	} else if (reply.startsTurn && live.view) {
		const text = `Go on in ${live.view.mode}, as the workflow section says.`
		// The event holds in any case, so its message has to appear in any case.
		await submitAs($, true, { text }, (reason) => notify($, `The agent's turn did not start, so type a message: ${reason}`))
	}
	// Claude Code itself puts the name of the mod in front.
	return { text: reply.message.replace(/^Workflow: /, '') }
}

/** Repair mode and off are the way out when the helper cannot run, so they work without it. */
async function withoutHelper($: EngineInterface, name: string, args: string, reason: string) {
	const command = `${name} ${args}`
	// The helper may never have answered in this session.
	live.session = await $.session.id()
	if (command === 'workflow disable' && !live.off) {
		live.off = true
		$.ui.invalidate('ui.render')
		$.ui.invalidate('tool.list')
		return { text: 'now off in this Claude Code instance, although its helper fails. No state, gate or tool limit applies; /workflow enable turns it back on.' }
	}
	if (command === 'workflow repair' && !live.off) {
		live.repair.set(live.session, reason)
		const text = `now in REPAIR mode, both scopes stand still. Cause: ${reason}. Agree with the human on the repair before modifying anything; do not work on the project. A restart ends repair mode.`
		live.view = { stored: [], ...live.view, mode: 'repair', chat: true, badge: REPAIR, section: `Workflow: ${text}`, selector: null }
		await redraw($)
		if (live.turnRuns) await sendSection($)
		return { text }
	}
	await showNotices($, [{ text: `Nothing changed: ${reason}`, tone: 'error' }])
	return {}
}

async function choose($: EngineInterface, event: string): Promise<void> {
	try {
		const reply = await ask($, { kind: 'choose', event })
		if (reply.message !== null) await announceToBoth($, reply.message)
		await showRest($, reply)
	} catch (error) {
		await showNotices($, [{ text: `Nothing changed: ${reasonOf(error)}`, tone: 'error' }])
		await openSelector($)
	}
}

export const register: Register = (on) => {
	// ---- The session ----------------------------------------------------------------------------

	on('session.start', async ($, e, next) => {
		live.governs = e.isInteractive && e.surface === 'terminal'
		const started = await next(e)
		if (!live.governs) return started
		await $.command.register({ name: 'proceed', description: 'Move the workflow on', argumentHint: '[q | n | s]', immediate: true, isTerminalOnly: true })
		await $.command.register({
			name: 'workflow',
			description: "Show the workflow's state, switch the scope, repair, or turn the workflow off and on",
			argumentHint: '[improve | project | repair | disable | enable]',
			immediate: true,
			isTerminalOnly: true,
		})
		$.ui.invalidate('tool.list')
		$.clock.every(WATCH_MS, () => void watch($).catch(() => undefined))
		try {
			await look($)
			await warnAboutPlanMode($)
		} catch (error) {
			notify($, `The workflow does not work: ${reasonOf(error)}`)
		}
		return started
	})

	on('turn.start', async ($, e, next) => {
		if (e.agentId === undefined) {
			live.turnRuns = true
			live.sending = false
		} else {
			// Only for a subagent does a row sent here go out with the first request.
			await sendSection($, e.agentId)
		}
		return next(e)
	})
	on('turn.complete', ($, e, next) => {
		if (e.agentId === undefined) {
			live.turnRuns = false
			afterTurn($, e.isAborted)
		}
		return next(e)
	})

	/** The summary may have dropped the state section. */
	on('session.compact', async ($, e, next) => {
		if (e.agentId !== undefined) {
			const compacted = await next(e)
			forgetSection(e.agentId)
			await sendSection($, e.agentId)
			return compacted
		}
		live.compacting = true
		try {
			const session = await $.session.id()
			const messages = e.trigger === 'precompute' ? null : takeReset(session)
			const compacted = messages ? { messages } : await next(e)
			forgetSection()
			if (live.turnRuns) {
				await sendPlan($, session)
				await sendSection($)
			}
			return compacted
		} finally {
			live.compacting = false
		}
	})

	on('session.load', async ($, e, next) => {
		const rewinds = e.id !== undefined && e.messages !== undefined
		if (isOn() && rewinds) {
			const rows = await $.session.messages({ id: await $.session.id() })
			const known = Array.isArray(rows) ? rows.flatMap(({ handle }) => handle ?? []) : []
			const kept = (e.messages ?? []).flatMap(({ handle }) => handle ?? [])
			const { refusal } = await ask($, { kind: 'rewind', known, kept })
			if (refusal !== null) return { skip: refusal }
		}
		const loaded = await next(e)
		if (loaded.id !== undefined) {
			// A rewound or cleared conversation may no longer hold the state section.
			if (e.messages !== undefined) live.sent.delete(loaded.id)
			live.view = null
			$.clock.after(50, () => void watch($).catch(() => undefined))
		}
		return loaded
	}).catch(($, e, next) => {
		if (next.called || standsBack() || e.id === undefined || e.messages === undefined) return next(e)
		return { skip: FAILED }
	})

	// ---- The human's events ---------------------------------------------------------------------

	on('command.run', { command: 'proceed' }, ($, e) => {
		const answered = live.proceeding.then(() => typed($, 'proceed', e.args))
		live.proceeding = answered.catch(() => undefined)
		return answered
	})
	on('command.run', { command: 'workflow' }, ($, e) => typed($, 'workflow', e.args))

	/** Claude Code keeps an unchanged mod in memory over this command, while the spec ends off and repair here. */
	on('command.run', { command: 'reload-plugins' }, async ($, e, next) => {
		const reloaded = await next(e)
		if (live.governs) {
			const wasOff = live.off
			live.off = false
			live.repair.clear()
			if (wasOff) {
				$.ui.invalidate('tool.list')
				live.sent.clear()
			}
			await look($).catch((error) => notify($, `The workflow does not work: ${reasonOf(error)}`))
		}
		return reloaded
	})

	// ---- Typed input ----------------------------------------------------------------------------

	on('prompt.submit', async ($, e, next) => {
		if (e.origin.kind === 'task-notification') {
			const ended = endedTask(e.text)
			if (ended !== null) live.tasks.delete(ended)
		}
		if (!isOn()) return next(e)
		try {
			await look($)
		} catch (error) {
			notify($, `The workflow does not work: ${reasonOf(error)}`)
		}
		if (takesNoChat()) return { drop: 'S7 (NOTES) takes a choice, not a message.' }
		await sendSection($)
		return next(e)
	}).catch(($, e, next) => (next.called || !takesNoChat() ? next(e) : { drop: FAILED }))

	/** Claude Code asks from the first letter of the argument on. A word typed to its end needs no list. */
	on('prompt.autocomplete', { text: /^\/workflow\s+\S+$/ }, async ($, e, next) => {
		const { suggestions } = await next(e)
		if (!live.governs || e.cursor !== e.text.length) return { suggestions }
		const matches = WORDS.filter(({ word }) => word.startsWith(e.token) && word !== e.token)
		return { suggestions: [...suggestions, ...matches.map(({ word, description }) => ({ text: word, description }))] }
	})

	/** In `S7` the selector owns the input. The workflow's own commands stay possible, because repair and off work in every state. */
	on('prompt.edit', async ($, e, next) => {
		const after = e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end)
		if (takesNoChat() && e.inputText !== '' && !after.startsWith('/')) {
			void pointToSelector($).catch(() => undefined)
			return { text: e.text, cursor: e.cursor }
		}
		const box = await next(e)
		live.draft = box.text
		return box
	})
	on('prompt.change', ($, e, next) => {
		live.draft = e.text
		return next(e)
	})
	on('ui.render', { component: 'PromptHint' }, ($, e, next) => {
		live.shellMode = e.props.isShellMode === true
		return next(e)
	})
	/** Enter hands the keyboard to the selector. Text from the history reaches the prompt box without an edit. */
	on('ui.key', { component: 'Prompt', action: ['chat:submit', 'chat:queueSubmit', 'chat:sendNow'] }, async ($, e, next) => {
		if (takesNoChat() && (live.shellMode || !OWN_COMMAND.test(live.draft))) {
			void swallowInput($).catch(() => undefined)
			return {}
		}
		// A `!` command starts a turn without `prompt.submit`.
		if (live.shellMode) await sendSection($)
		return next(e)
	})

	// ---- Permission modes -----------------------------------------------------------------------

	on('ui.key', { component: 'Prompt', action: 'chat:cycleMode' }, ($, e, next) => {
		if (!isOn()) return next(e)
		notify($, 'The state decides what may run, so the permission mode stays. /workflow disable frees it.')
		return {}
	})
	on('command.run', { command: 'plan' }, ($, e, next) => {
		if (!isOn()) return next(e)
		notify($, 'The workflow has its own states for planning, so plan mode stays off. /workflow disable frees it.')
		return {}
	}).catch(($, e, next) => (next.called || !isOn() ? next(e) : { text: FAILED }))
	on('config.set', { key: 'permissionMode' }, ($, e, next) =>
		isOn() ? { deny: 'The state decides what may run. Type /workflow disable to change the permission mode.' } : next(e),
	).catch(($, e, next) => (next.called || !isOn() ? next(e) : { deny: FAILED }))
	on('state.set', { plugin: 'engine', key: 'mode' }, ($, e, next) => {
		if (isOn() && e.value === 'plan') notify($, PLAN_MODE_HINT)
		return next(e)
	})

	// ---- Tools ----------------------------------------------------------------------------------

	on('tool.check', async ($, e, next) => {
		// The human's own deny rules hold in every state, in repair mode and while the workflow is off.
		const beneath = await next(e)
		if (!isOn() || beneath.decision === 'deny') return beneath
		if (live.repair.has(await $.session.id())) {
			await sendSections($, e.agentId)
			return { decision: 'allow' }
		}
		if (e.tool === 'workflow_advance' && e.agentId !== undefined) {
			return { decision: 'deny', reason: NO_EVENTS }
		}
		if (e.agentId === undefined && live.restarts.has(live.session)) return { decision: 'deny', reason: END_TURN }
		const input = (typeof e.input === 'object' && e.input !== null ? e.input : {}) as Record<string, unknown>
		const reply = await ask($, { kind: 'judge', call: { tool: e.tool, input, isReadOnly: e.isReadOnly === true } })
		if (reply.message !== null) {
			await announce($, reply.message)
			await redraw($)
		}
		await sendSections($, e.agentId)
		const verdict = reply.verdict
		if (!verdict) return { decision: 'deny', reason: FAILED }
		if (verdict.decision === 'none') return beneath
		return verdict.reason ? { decision: verdict.decision, reason: verdict.reason } : { decision: verdict.decision }
	}).catch(($, e, next) => (standsBack() ? next(e) : { decision: 'deny', reason: FAILED }))

	/** Follows the commands that go on running beside the turn. */
	on('tool.call', async ($, e, next) => {
		const ran = await next(e)
		const result = 'result' in ran ? ran.result : undefined
		const started = startedTask(e.tool, result)
		const stopped = stoppedTask(e.tool, result)
		if (started !== null) live.tasks.add(started)
		if (stopped !== null) live.tasks.delete(stopped)
		return ran
	})
	on('classic.Stop', ($, e, next) => {
		if (e.background_tasks) live.tasks = new Set(e.background_tasks.filter(({ type }) => type !== 'subagent').map(({ id }) => id))
		return next(e)
	})

	on('tool.list', async ($, e, next) => {
		const listed = await next(e)
		return isOn() && listed.value ? { value: [...listed.value, ...TOOLS] } : listed
	})

	on('tool.run', { tool: 'workflow_advance' }, async ($, e) => {
		if (!isOn()) return { deny: OFF_ANSWER }
		const reply = await ask($, { kind: 'advance', state: String(e.state) })
		const resets = typeof reply.reset === 'string' && reply.message !== null
		if (typeof reply.reset === 'string' && reply.message !== null) {
			live.resets.set(live.session, reply.reset)
			live.restarts.set(live.session, reply.message)
		}
		if (reply.message !== null) {
			await announce($, reply.message)
			await redraw($)
			await sendSection($)
		}
		if (!reply.answer) return { deny: FAILED }
		return reply.answer.isError ? { deny: reply.answer.text } : { result: resets ? `${reply.answer.text} ${END_TURN}` : reply.answer.text }
	}).catch(() => ({ deny: `Nothing changed. ${FAILED}` }))

	on('tool.run', { tool: 'workflow_state' }, async ($) => {
		if (!isOn()) return { result: 'The workflow is off.' }
		await look($)
		return { result: live.view?.section ?? FAILED }
	})

	// ---- What the human sees --------------------------------------------------------------------

	on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
		const labels = await next(e)
		const badge = isOn() ? badgeNow() : null
		if (!badge) return labels
		const { Box, Text } = $.ui.resolve(e)
		return (
			<Box gap={1}>
				{labels}
				<Text bold color={badge.colour}>
					{badge.text}
				</Text>
			</Box>
		)
	})

	on('ui.render', { component: 'Pane', requestId: SELECTOR }, ($, e) => {
		const { Box, Select, Text } = $.ui.resolve(e)
		const selector = live.view?.selector
		if (!selector) return <Text dimColor>Nothing to choose.</Text>
		return (
			<Box flexDirection="column">
				{live.notices.map(({ text, tone }) => (
					<Text color={tone}>{text}</Text>
				))}
				<Text>{selector.title}</Text>
				<Select key="choice" label="Choice: " autoFocus options={selector.choices.map(({ label, event }) => ({ label, value: event }))} onSelect={(event) => choose($, event)} />
			</Box>
		)
	})

	on('ui.render', { component: 'Pane', requestId: NOTICE }, ($, e) => {
		const { Box, Text } = $.ui.resolve(e)
		return (
			<Box flexDirection="column">
				{live.notices.map(({ text, tone }) => (
					<Text color={tone}>{text}</Text>
				))}
			</Box>
		)
	})

	on('ui.render', { component: 'Pane', requestId: REPORT }, ($, e) => {
		const { Text } = $.ui.resolve(e)
		return <Text>{live.view?.section ?? 'The workflow is off.'}</Text>
	})
}

/** Repair mode that began without the helper is not in its last answer. */
function badgeNow(): { text: string; colour: string } | null {
	if (live.repair.has(live.session) && live.view?.mode !== 'repair') return REPAIR
	return live.view?.badge ?? null
}
