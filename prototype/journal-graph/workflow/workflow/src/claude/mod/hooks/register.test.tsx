/**
 * The mod on the engine's test kit. A script plays the helper process, so what is tested is what the mod
 * does with an answer, and what it does without one. `test/runtime/claude-mod.test.ts` names the
 * requirements these tests cover.
 */

import type { On } from 'claude-code'
import { type Engine, expect, mock, test } from 'claude-code/testing'
import { live } from './live'
import type { Question, Reply, Request, View } from './protocol'
import { register } from './register'
import { submitAs } from './send'
import { redraw, showRest } from './show'

const VIEW: View = {
	mode: 'S1',
	chat: true,
	badge: { text: 'S1 (ALIGN)', colour: '#3b82f6' },
	section: 'section of S1',
	selector: null,
	stored: ['/agent/project.json', '/agent/workflow.json'],
}
const NOTES: Partial<View> = {
	mode: 'S7',
	chat: false,
	badge: { text: 'S7 (NOTES)', colour: '#808790' },
	section: 'section of S7',
	selector: { title: 'Reflect', choices: [{ label: 'back to aligning', event: 'human: done reflecting' }, { label: 'switch', event: 'human: work on the workflow' }] },
}

type Script = (question: Question, request: Request) => Partial<Omit<Reply, 'view'>> & { view?: Partial<View> | null }

/** Claude Code beneath the mod, with everything the mod asks of it. */
class World {
	/** What the helper answers. `null` makes it fail. */
	script: Script | null = () => ({})
	readonly requests: Request[] = []
	readonly toasts: string[] = []
	readonly open = new Set<string>()
	/** The panes that asked for the keyboard when they opened last. */
	readonly focused = new Set<string>()
	readonly submitted: string[] = []
	/** What the prompt box holds. */
	box = ''
	/** The prompts the mod itself sent. */
	readonly sent: { text: string; asUser: boolean }[] = []
	/** The state sections the agent had when each of them came in. */
	readonly knew: string[][] = []
	refusesPrompts = false
	/** Why Claude Code lets no prompt of the mod in, though the call itself succeeds. */
	drops: string | null = null
	/** Keeps a prompt of the mod waiting for its turn. */
	holds: Promise<void> | null = null
	/** Whether the prompt box takes what the mod puts into it. */
	fills = true
	/** What the human does while the helper works. */
	meanwhile: () => void = () => undefined
	readonly loaded: string[] = []
	/** The commands the mod registered, then those that reached Claude Code. */
	readonly commands: string[] = []
	/** What Claude Code does when it runs a command of its own. */
	runs: (command: string) => Promise<void> = async () => undefined
	/** Calls of tools that ran. */
	ran = 0
	/** What Claude Code and the human's own rules say about a tool call. */
	beneath: { decision: 'allow' | 'ask' | 'deny'; reason?: string } = { decision: 'ask' }
	mode = 'default'
	session = 'me'
	rows: { uuid: string; handle: string }[] = []
	agents: { id: string; status: string }[] = []
	stamp = 1
	/** What a tool answers. */
	result: unknown = {}
	running = 0
	overlapped = false
	readonly clock
	readonly appended

	constructor(on: On) {
		this.clock = mock.clock(on)
		this.appended = mock.session(on)
		const answer = (event: string, value: (e: never) => unknown) => (on as unknown as (event: string, hook: (_: unknown, e: never) => unknown) => void)(event, (_, e) => value(e))
		answer('session.start', (e: { cwd: string }) => ({ cwd: e.cwd }))
		answer('session.id', () => ({ value: this.session }))
		answer('session.root', () => ({ value: '/project' }))
		answer('session.info', () => ({ value: { transcriptPath: `/transcripts/${this.session}.jsonl` } }))
		answer('session.messages', () => ({ value: this.rows }))
		answer('session.load', (e: { id: string }) => {
			// The kit lets no test say that a session was loaded, only that it was not.
			this.loaded.push(e.id)
			return { skip: 'by Claude Code' }
		})
		answer('session.compact', (e: { messages: unknown }) => ({ messages: e.messages }))
		answer('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }))
		answer('agent.list', () => ({ value: this.agents }))
		answer('command.register', (e: { name: string }) => {
			this.commands.push(e.name)
			return { value: { command: e.name } }
		})
		answer('command.run', async (e: { command: string }) => {
			this.commands.push(e.command)
			await this.runs(e.command)
			return { text: 'by Claude Code' }
		})
		on('ui.render', { component: 'SessionMode' }, ($, e) => {
			const { Text } = $.ui.resolve(e)
			return <Text>labels</Text>
		})
		answer('ui.invalidate', () => ({ value: undefined }))
		on('state.get', { plugin: 'engine', key: 'mode' } as never, () => ({ value: { value: this.mode, version: 1 } }) as never)
		answer('ui.toast', (e: { text: string }) => {
			this.toasts.push(e.text)
			return { value: undefined }
		})
		answer('ui.open', (e: { id: string; focus?: true }) => {
			this.open.add(e.id)
			if (e.focus) this.focused.add(e.id)
			else this.focused.delete(e.id)
			return { value: { isPlaced: true } }
		})
		answer('ui.close', (e: { id: string }) => {
			this.open.delete(e.id)
			return { value: undefined }
		})
		answer('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: this.stamp, isLink: false } }))
		answer('prompt.read', () => ({ value: { text: this.box, cursor: this.box.length } }))
		answer('prompt.fill', (e: { text: string }) => {
			if (!this.fills) return { text: this.box, cursor: 0, isFilled: false, refusal: 'dialog' }
			this.box = e.text
			return { text: e.text, cursor: e.text.length, isFilled: true }
		})
		answer('prompt.submit', async (e: { text: string; origin: { kind: string; asUser?: boolean } }) => {
			if (e.origin.kind === 'plugin') {
				await this.holds
				if (this.refusesPrompts) throw new Error('no prompts today')
				if (this.drops !== null) return { drop: this.drops }
				this.sent.push({ text: e.text, asUser: e.origin.asUser === true })
				this.knew.push(this.sections())
			}
			this.submitted.push(e.text)
			return { text: e.text }
		})
		answer('prompt.edit', (e: { text: string; start: number; end: number; inputText: string }) => {
			const text = e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end)
			return { text, cursor: text.length }
		})
		answer('prompt.change', () => ({}))
		answer('prompt.autocomplete', () => ({ suggestions: [] }))
		answer('config.set', (e: { value: unknown }) => ({ value: e.value }))
		answer('turn.start', (e: { turnId: string }) => ({ turnId: e.turnId }))
		answer('turn.complete', () => ({ text: '' }))
		answer('tool.check', () => this.beneath)
		answer('tool.call', () => {
			this.ran += 1
			return { result: this.result }
		})
		answer('tool.list', () => ({ value: [{ name: 'Read', description: 'reads', mcp: false }] }))
		answer('classic.Stop', () => ({}))
		on('process.run', async (_, e) => {
			this.overlapped ||= this.running > 0
			this.running += 1
			await Promise.resolve()
			this.meanwhile()
			this.running -= 1
			const request = JSON.parse(String((e as unknown as { init?: { stdin?: string }; stdin?: string }).init?.stdin ?? (e as unknown as { stdin?: string }).stdin)) as Request
			this.requests.push(request)
			const ended = { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
			if (!this.script) return { value: { ...ended, exitCode: 1, stderr: 'Error: disk on fire' } }
			const { view, ...rest } = this.script(request.question, request)
			const reply: Reply = {
				memory: request.memory,
				message: null,
				notices: [],
				startsTurn: false,
				report: null,
				travel: null,
				answer: null,
				reset: null,
				verdict: { decision: 'none', reason: '' },
				refusal: null,
				...rest,
				view: view === null || rest.memory?.off ? null : { ...VIEW, ...view },
			}
			return { value: { ...ended, stdout: JSON.stringify(reply) } }
		})
	}

	get last(): Request {
		return this.requests.at(-1)!
	}

	/** The mod's rows in the conversation, as text. */
	rowsSent(): string[] {
		return this.appended.appended().map((row) => JSON.stringify(row))
	}

	/** The state sections sent so far: to whom, and about which state. */
	sections(): string[] {
		return this.appended.appended().flatMap((row) => {
			const [, state] = /section of (S\w+)/.exec(JSON.stringify(row)) ?? []
			return state ? [`${(row as { agentId?: string }).agentId ?? 'agent'}: ${state}`] : []
		})
	}
}

const human = { kind: 'composer' } as const
const loose = ($: Engine) => $ as unknown as Record<string, Record<string, (e: unknown) => Promise<any>>>

async function terminal($: Engine): Promise<void> {
	await $.session.start({ cwd: '/project', surface: 'terminal', isInteractive: true })
}
const type = ($: Engine, command: string, args = '') => loose($).command!.run!({ command, args, origin: human, presentation: {} })
const check = ($: Engine, tool: string, more = {}) => loose($).tool!.check!({ tool, input: {}, tool_use_id: 'call', ...more })
const endTurn = ($: Engine, turnId: string, more = {}) => loose($).turn!.complete!({ turnId, answer: '', reason: 'answer', ...more })
const submit = ($: Engine, text: string, origin: unknown = human) => loose($).prompt!.submit!({ text, wait: false, origin })
const edit = ($: Engine, text: string, inputText: string) =>
	loose($).prompt!.edit!({ origin: human, text, cursor: text.length, start: text.length, end: text.length, inputText })

/** What the pane for the human alone shows: colour and text. */
async function notices($: Engine): Promise<unknown[]> {
	const ui = await $.ui.mount(pane('workflow-notice'))
	const shown = (await ui.findAll({ type: 'Text' })).map(({ props, text }) => [props.color, text])
	await ui.unmount()
	return shown
}

/** The hooks of an event the kit cannot raise, called as the engine would, in a mod of the test's own. */
function direct(event: string, matching: Record<string, unknown> = {}) {
	const found: ((...args: unknown[]) => unknown)[] = []
	const on = (name: string, ...rest: unknown[]) => {
		const hook = rest.at(-1) as (...args: unknown[]) => unknown
		const matcher = (rest.length > 1 ? rest[0] : {}) as Record<string, unknown>
		const matches = Object.entries(matcher).every(([key, value]) => (Array.isArray(value) ? value.includes(matching[key]) : value === matching[key]))
		if (name === event && matches) found.push(hook)
		return { catch: () => undefined }
	}
	register(on as never, {} as never)
	expect(found).toHaveLength(1)
	const toasts: string[] = []
	const opened: string[] = []
	const sent: string[] = []
	const box = { text: '' }
	const $ = {
		prompt: { read: async () => ({ ...box }), fill: async ({ text }: { text: string }) => (box.text = text, { isFilled: true }) },
		ui: { toast: (text: string) => toasts.push(text), open: async ({ id }: { id: string }) => opened.push(id), close: async () => undefined, invalidate: () => undefined },
		session: { append: async (row: unknown) => (sent.push(JSON.stringify(row)), {}) },
	}
	/** Whether the event went on to Claude Code, and what came back. */
	const raise = async (more: Record<string, unknown> = {}, beneath: unknown = {}) => {
		let passed = false
		const result = await found[0]!($, { ...matching, ...more }, async () => {
			passed = true
			return beneath
		})
		return { passed, result }
	}
	return { $: $ as never, raise, toasts, opened, sent, box }
}

/** How the test's own mod stands. */
function stands(more: Partial<typeof live>): void {
	Object.assign(live, { governs: true, off: false, session: 'me', view: VIEW, draft: '', kept: '', shellMode: false, sending: false, ...more })
	live.repair.clear()
	live.sent.clear()
}

/** What the mod does without letting the event wait for it. */
async function settled(): Promise<void> {
	for (let round = 0; round < 20; round += 1) await Promise.resolve()
}

const pane = (requestId: string) =>
	({
		plugin: 'workflow',
		component: 'Pane',
		requestId,
		surface: 'terminal',
		props: { title: 'Workflow', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
	}) as never

test('in a terminal: two commands, and the badge beside the labels', async ($, on) => {
	const world = new World(on)
	await terminal($)
	expect(world.commands).toEqual(['proceed', 'workflow'])
	expect(world.last).toMatchObject({ cwd: '/project', sessionId: 'me', transcript: '/transcripts/me.jsonl', dataDir: '/data' })

	const ui = await $.ui.mount({ plugin: 'workflow', component: 'SessionMode', requestId: 'session-mode', surface: 'terminal', props: { modes: [] } } as never)
	const badge = await ui.find({ type: 'Text', text: /S1 \(ALIGN\)/ })
	expect(badge?.props).toMatchObject({ bold: true, color: '#3b82f6' })
	expect(await ui.find({ type: 'Text', text: /labels/ })).toBeDefined()
	await ui.unmount()
})

for (const [name, start] of [['headless', { surface: null, isInteractive: false }], ['the desktop app', { surface: 'desktop', isInteractive: true }]] as const) {
	test(`outside a terminal the mod does nothing: ${name}`, async ($, on) => {
		const world = new World(on)
		await $.session.start({ cwd: '/project', ...start })
		expect(await check($, 'Edit')).toEqual({ decision: 'ask' })
		expect(await submit($, 'hello')).toMatchObject({ text: 'hello' })
		expect(world.requests).toHaveLength(0)
		expect(world.rowsSent()).toHaveLength(0)
	})
}

test('the verdict replaces what Claude Code would do with the call, but for a deny rule of the human', async ($, on) => {
	const world = new World(on)
	await terminal($)
	for (const decision of ['allow', 'ask', 'deny'] as const) {
		world.script = () => ({ verdict: { decision, reason: decision === 'allow' ? '' : 'because' } })
		// Whether Claude Code alone would allow the call or ask is all that a permission mode changes.
		for (const beneath of ['allow', 'ask'] as const) {
			world.beneath = { decision: beneath }
			expect((await check($, 'Bash')).decision).toBe(decision)
		}
		world.beneath = { decision: 'deny', reason: 'a rule of the human' }
		expect(await check($, 'Bash')).toMatchObject({ decision: 'deny', reason: 'a rule of the human' })
	}
	world.script = () => ({ verdict: { decision: 'none', reason: '' } })
	world.beneath = { decision: 'ask' }
	expect((await check($, 'Read')).decision).toBe('ask')
})

test('the tool\'s own word on read-only reaches the verdict', async ($, on) => {
	const world = new World(on)
	await terminal($)
	await check($, 'Bash', { input: { command: 'ls' }, isReadOnly: true })
	expect(world.last.question).toEqual({ kind: 'judge', call: { tool: 'Bash', input: { command: 'ls' }, isReadOnly: true } })
	await check($, 'Bash', { input: { command: 'rm a' } })
	expect(world.last.question).toEqual({ kind: 'judge', call: { tool: 'Bash', input: { command: 'rm a' }, isReadOnly: false } })
})

test('a refused call never runs', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = () => ({ verdict: { decision: 'deny', reason: 'not in S1' } })
	const refused = await $.tool.call({ tool: 'Read', file_path: '/a' })
	expect(JSON.stringify(refused)).toContain('not in S1')
	expect(world.ran).toBe(0)
})

test('a check that cannot decide refuses the call', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = null
	expect((await check($, 'Read')).decision).toBe('deny')
	world.script = () => ({ verdict: null })
	expect((await check($, 'Read')).decision).toBe('deny')
	world.beneath = { decision: 'allow' }
	world.script = null
	expect((await check($, 'Read')).decision).toBe('deny')
})

test('repair and off work without the helper, and then the mod refuses nothing', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = null
	expect((await type($, 'workflow', 'repair')).text).toMatch(/REPAIR mode.*disk on fire/)
	expect((await check($, 'Edit')).decision).toBe('allow')
	world.beneath = { decision: 'deny' }
	expect((await check($, 'Edit')).decision).toBe('deny')
	world.beneath = { decision: 'ask' }
	expect((await type($, 'workflow', 'disable')).text).toMatch(/now off/)
	expect(await check($, 'Edit')).toEqual({ decision: 'ask' })
	expect(await type($, 'proceed')).toEqual({})
	expect(await notices($)).toEqual([['error', expect.stringContaining('disk on fire')]])
})

test('while off, nothing is refused, shown or sent', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = (question) => (question.kind === 'command' ? { memory: { off: true, repair: null, arrival: null }, message: 'Workflow: now off.' } : {})
	expect(await type($, 'workflow', 'disable')).toEqual({ text: 'now off.' })
	const asked = world.requests.length
	expect(await check($, 'EnterPlanMode')).toEqual({ decision: 'ask' })
	expect(await submit($, 'hello')).toMatchObject({ text: 'hello' })
	expect(await type($, 'plan')).toMatchObject({ text: 'by Claude Code' })
	expect(await loose($).config!.set!({ key: 'permissionMode', value: 'plan', previous: 'default', provider: {}, origin: human })).toEqual({ value: 'plan' })
	await world.clock.advance(5000)
	expect(world.requests).toHaveLength(asked)
	expect(world.rowsSent()).toHaveLength(0)
})

test('after off, the last state section stays and no new one follows', async ($, on) => {
	const world = new World(on)
	await terminal($)
	await submit($, 'one')
	const sent = world.rowsSent().filter((row) => row.includes('section of S1'))
	expect(sent).toHaveLength(1)
	world.script = (question) => (question.kind === 'command' ? { memory: { off: true, repair: null, arrival: null }, message: 'Workflow: now off.' } : {})
	expect(await type($, 'workflow', 'disable')).toEqual({ text: 'now off.' })
	expect(await submit($, 'two')).toMatchObject({ text: 'two' })
	expect(world.rowsSent().filter((row) => row.includes('section of'))).toEqual(sent)
})

test('a subagent is judged like the agent, and fires no event', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = () => ({ verdict: { decision: 'deny', reason: 'not in S1' } })
	expect(await check($, 'Edit', { agentId: 'sub' })).toMatchObject({ decision: 'deny', reason: 'not in S1' })
	world.script = () => ({ verdict: { decision: 'allow', reason: '' } })
	const asked = world.requests.length
	expect((await check($, 'workflow_advance', { agentId: 'sub' })).decision).toBe('deny')
	expect(world.requests).toHaveLength(asked)
	expect((await check($, 'workflow_advance')).decision).toBe('allow')
})

test('the agent has the two tools beside all others, in every state, unless the workflow is off', async () => {
	const { raise } = direct('tool.list')
	const names = async () => ((await raise({}, { value: [{ name: 'Read' }, { name: 'Edit' }] })).result as { value: { name: string }[] }).value.map(({ name }) => name)
	stands({})
	expect(await names()).toEqual(['Read', 'Edit', 'workflow_advance', 'workflow_state'])
	stands({ off: true })
	expect(await names()).toEqual(['Read', 'Edit'])
	stands({ governs: false })
	expect(await names()).toEqual(['Read', 'Edit'])
})

test('the words behind /workflow complete from their first letter on', async ($, on) => {
	new World(on)
	await terminal($)
	const offered = async (text: string, cursor = text.length) => {
		const token = /\S*$/.exec(text.slice(0, cursor))![0]
		const { suggestions } = await loose($).prompt!.autocomplete!({ text, cursor, token, start: cursor - token.length })
		return suggestions.map((row: { text: string }) => row.text)
	}
	expect(await offered('/workflow i')).toEqual(['improve'])
	expect(await offered('/workflow e')).toEqual(['enable'])
	expect(await offered('/workflow improve')).toEqual([])
	expect(await offered('/workflow x')).toEqual([])
	expect(await offered('/workflow im', '/workflow i'.length)).toEqual([])
	expect(await offered('/proceed i')).toEqual([])
	expect(await offered('say /workflow i')).toEqual([])
})

test('the key that switches the permission mode does nothing while the workflow is on', async () => {
	const { raise, toasts } = direct('ui.key', { component: 'Prompt', action: 'chat:cycleMode' })
	stands({})
	expect((await raise()).passed).toBe(false)
	expect(toasts).toHaveLength(1)
	stands({ off: true })
	expect((await raise()).passed).toBe(true)
})

test('in S7, Enter sends a command and nothing else', async () => {
	for (const action of ['chat:submit', 'chat:queueSubmit', 'chat:sendNow']) {
		const { raise, opened, box } = direct('ui.key', { component: 'Prompt', action })
		box.text = 'from the history'
		stands({ view: { ...VIEW, ...NOTES }, draft: box.text })
		expect((await raise()).passed).toBe(false)
		await settled()
		// The input is empty first: over a text, Claude Code keeps the keyboard from the selector.
		expect(box.text).toBe('')
		expect(opened).toEqual(['workflow-selector'])
		stands({ view: { ...VIEW, ...NOTES }, draft: '/ls', shellMode: true })
		expect((await raise()).passed).toBe(false)
		for (const draft of ['/workflow repair', '/workflow', '/proceed']) {
			stands({ view: { ...VIEW, ...NOTES }, draft })
			expect((await raise()).passed).toBe(true)
		}
		for (const draft of ['/clear', '/workflows', '']) {
			stands({ view: { ...VIEW, ...NOTES }, draft })
			expect((await raise()).passed).toBe(false)
		}
		stands({ draft: 'hello' })
		expect((await raise()).passed).toBe(true)
	}
})

test('a text that the key has left in the input survives S7', async () => {
	const { $, raise, box } = direct('ui.key', { component: 'Prompt', action: 'chat:submit' })
	const enter = async (text: string, more = {}) => {
		box.text = text
		Object.assign(live, { draft: text, shellMode: false, ...more })
		expect((await raise()).passed).toBe(false)
		await settled()
		expect(box.text).toBe('')
	}
	stands({ view: { ...VIEW, ...NOTES } })
	await enter('my answer')
	// What follows replaces it by nothing: an empty Enter, a command of Claude Code and a shell command.
	await enter('')
	await enter('/clear')
	await enter('ls', { shellMode: true })
	await redraw($)
	expect(box.text).toBe('')
	live.view = VIEW
	box.text = 'typed since'
	await redraw($)
	expect(box.text).toBe('typed since')
	box.text = ''
	await redraw($)
	expect(box.text).toBe('my answer')
	box.text = ''
	await redraw($)
	expect(box.text).toBe('')
})

test('after a switch of the session nothing goes by what the mod knew of the last one', async () => {
	const timers: (() => void)[] = []
	const loaded: string[] = []
	const { $ } = direct('ui.key', { component: 'Prompt', action: 'chat:submit' })
	Object.assign($, { clock: { after: (_: number, run: () => void) => timers.push(run) } })
	Object.assign(($ as { session: object }).session, { load: async ({ id }: { id: string }) => (loaded.push(id), {}) })
	stands({})
	await showRest($, { notices: [], travel: 'owner', report: null } as never)
	expect(live.view).toBe(VIEW)
	for (const run of timers) run()
	await settled()
	expect(loaded).toEqual(['owner'])
	expect(live.view).toBeNull()
})

test('a shell command of the human starts its turn with the state section', async () => {
	const { raise, sent } = direct('ui.key', { component: 'Prompt', action: 'chat:submit' })
	stands({ draft: 'hello' })
	expect((await raise()).passed).toBe(true)
	// A message gets the section at `prompt.submit`.
	expect(sent).toEqual([])
	stands({ draft: '!ls', shellMode: true })
	expect((await raise()).passed).toBe(true)
	expect(sent.join()).toContain('section of S1')
	await raise()
	expect(sent).toHaveLength(1)
	stands({ draft: '!ls', shellMode: true, off: true })
	expect((await raise()).passed).toBe(true)
	expect(sent).toHaveLength(1)
})

test('when the session comes into plan mode, the human reads what to do', async () => {
	const { raise, toasts } = direct('state.set', { plugin: 'engine', key: 'mode' })
	stands({})
	expect((await raise({ value: 'acceptEdits' })).passed).toBe(true)
	expect(toasts).toHaveLength(0)
	await raise({ value: 'plan' })
	expect(toasts[0]).toMatch(/\/workflow disable, leave plan mode, then \/workflow enable/)
	stands({ off: true })
	await raise({ value: 'plan' })
	expect(toasts).toHaveLength(1)
})

test('the human cannot switch the permission mode by command or setting while the workflow is on', async ($, on) => {
	const world = new World(on)
	await terminal($)
	expect(await type($, 'plan')).toEqual({})
	expect(await loose($).config!.set!({ key: 'permissionMode', value: 'plan', previous: 'default', provider: {}, origin: human })).toHaveProperty('deny')
	expect(await loose($).config!.set!({ key: 'theme', value: 'dark', previous: 'light', provider: {}, origin: human })).toEqual({ value: 'dark' })
	expect(world.toasts).toHaveLength(1)
})

test('an event: the human and the agent read its message, and a refusal is a notification alone', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = () => ({ message: 'Workflow: now S2.', startsTurn: true, view: { mode: 'S2', section: 'section of S2' } })
	expect(await type($, 'proceed')).toEqual({ text: 'now S2.' })
	expect(world.last.question).toEqual({ kind: 'command', name: 'proceed', args: '' })
	// The kit plays no person who typed the command, so the prompt follows after it, as it does for the key.
	expect(world.sent).toEqual([])
	await world.clock.advance(1000)
	expect(world.sent.splice(0)).toEqual([{ text: 'Go on in S2, as the workflow section says.', asUser: false }])
	expect(world.toasts).toEqual([])
	world.refusesPrompts = true
	expect(await type($, 'proceed')).toEqual({ text: 'now S2.' })
	await world.clock.advance(1000)
	expect(world.toasts.splice(0).join()).toContain('did not start')
	const rows = world.rowsSent().length
	for (const tone of ['error', 'warning'] as const) {
		world.script = () => ({ notices: [{ text: 'The gate refuses.', tone }] })
		expect(await type($, 'proceed')).toEqual({})
		expect(world.open.has('workflow-notice')).toBe(true)
		expect(await notices($)).toEqual([[tone, 'The gate refuses.']])
	}
	expect(world.rowsSent()).toHaveLength(rows)
	await world.clock.advance(20_000)
	expect(world.open.has('workflow-notice')).toBe(false)
	await type($, 'proceed')
	world.script = () => ({ message: 'Workflow: now S3.' })
	await type($, 'proceed')
	expect(world.open.has('workflow-notice')).toBe(false)
})

const SPEC: ReturnType<Script> = { message: 'Workflow: now S2.', startsTurn: true, view: { mode: 'S2', section: 'section of S2' } }

test('the key fires proceed, then sends the text in the input, word for word', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = () => SPEC
	world.box = '  yes, both\n\nmail a@b.c, and /proceed is text  '
	const text = world.box
	expect(await type($, 'proceed')).toEqual({ text: 'now S2.' })
	// The state has changed, and only then the text goes out.
	expect(world.last.question).toEqual({ kind: 'command', name: 'proceed', args: '' })
	expect(world.sent).toEqual([])
	await world.clock.advance(1000)
	expect(world.requests.map(({ question }) => question)).toContainEqual({ kind: 'command', name: 'proceed', args: '' })
	expect(world.toasts).toEqual([])
	expect(world.sent).toEqual([{ text, asUser: true }])
	expect(world.box).toBe('')
})

test('the text stays in the input when the state does not move or the destination has no chat', async ($, on) => {
	const world = new World(on)
	await terminal($)
	const scripts: Script[] = [
		() => ({ notices: [{ text: 'The gate refuses.', tone: 'error' }] }),
		() => ({ message: 'Workflow: REPAIR.', view: { mode: 'repair' } }),
		() => ({ message: 'Workflow: now S7.', view: NOTES }),
		() => ({ memory: { off: true, repair: null, arrival: null }, notices: [{ text: 'The workflow is off.', tone: 'error' }] }),
	]
	for (const script of scripts) {
		world.script = script
		world.box = ' my answer '
		await type($, 'proceed')
		await world.clock.advance(1000)
		expect(world.box).toBe(' my answer ')
	}
	expect(world.sent).toEqual([])
})

test('without text the key does what /proceed does', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = () => SPEC
	for (const box of ['', ' \n ']) {
		world.box = box
		expect(await type($, 'proceed')).toEqual({ text: 'now S2.' })
		await world.clock.advance(1000)
	}
	const goOn = { text: 'Go on in S2, as the workflow section says.', asUser: false }
	expect(world.sent).toEqual([goOn, goOn])
})

test('with an @file mention, an image or a shortened text in the input, the key does nothing and says why', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = () => SPEC
	const asked = world.requests.length
	for (const [box, why] of [['see @src/a.ts', '@file'], ['@"my file.md" first', '@file'], ['look [Image #1] here', 'image'], ['[Pasted text #1 +68 lines]', 'shortened'], ['see [Pasted text #2] there', 'shortened'], ['start [...Truncated text #1 +90 lines...] end', 'shortened'], ['[✦ Team setup guide #1 +9 lines]', 'shortened']] as const) {
		world.box = box
		expect(await type($, 'proceed')).toEqual({})
		expect(world.box).toBe(box)
		expect(world.toasts.splice(0).join()).toContain(why)
	}
	expect(world.requests).toHaveLength(asked)
	expect(world.sent).toEqual([])
})

test('text that could not be sent comes back into the input', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = () => SPEC
	world.refusesPrompts = true
	world.box = 'my answer'
	await type($, 'proceed')
	await world.clock.advance(1000)
	expect(world.box).toBe('my answer')
	expect(world.toasts.join()).toContain('not sent')
})

test('workflow_advance answers the agent, and an error is one for the agent too', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = () => ({ message: 'Workflow: now S4.', answer: { text: 'Workflow: now S4.', isError: false }, view: { mode: 'S4', section: 'section of S4' } })
	const run = () => loose($).tool!.run!({ tool: 'workflow_advance', state: 'S4', tool_use_id: 'call' })
	expect(await run()).toMatchObject({ result: 'Workflow: now S4.' })
	expect(world.last.question).toEqual({ kind: 'advance', state: 'S4' })
	expect(world.rowsSent().join()).toContain('now S4')
	expect(world.rowsSent().join()).toContain('section of S4')
	world.script = () => ({ answer: { text: 'Nothing changed.', isError: true } })
	expect(await run()).toEqual({ deny: 'Nothing changed.' })
	world.script = null
	expect((await run()).deny).toContain('Nothing changed')
})

/** The helper as it is: it accepts an event unless a turn runs. */
const guarded: Script = (question, { turnRuns }) =>
	question.kind !== 'command' ? { view: SPEC.view! } : turnRuns ? { notices: [{ text: 'A turn runs.', tone: 'warning' }], view: SPEC.view! } : SPEC
const GO_ON = { text: 'Go on in S2, as the workflow section says.', asUser: false }

test('two presses at once move one state and send one prompt, with text and without', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = guarded
	for (const [box, prompt] of [['my answer', { text: 'my answer', asUser: true }], ['', GO_ON]] as const) {
		world.box = box
		const answers = await Promise.all([type($, 'proceed'), type($, 'proceed')])
		expect(answers).toEqual([{ text: 'now S2.' }, {}])
		expect(world.last.turnRuns).toBe(true)
		await world.clock.advance(1000)
		expect(world.sent.splice(0)).toEqual([prompt])
		await loose($).turn!.start!({ text: 'x', turnId: 't' })
		await endTurn($, 't')
	}
	// The turn is over, so the key works again.
	expect(await type($, 'proceed')).toEqual({ text: 'now S2.' })
	expect(await type($, 'proceed')).toEqual({})
})

test('the key moves nothing for as long as its prompt waits for a turn', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = guarded
	let start = () => {}
	world.holds = new Promise((resolve) => { start = resolve })
	world.box = 'my answer'
	expect(await type($, 'proceed')).toEqual({ text: 'now S2.' })
	for (const minutes of [1, 10]) {
		await world.clock.advance(minutes * 60_000)
		expect(await type($, 'proceed')).toEqual({})
		expect(world.last.turnRuns).toBe(true)
	}
	expect(world.sent).toEqual([])
	start()
	await world.clock.advance(1)
	expect(world.sent).toEqual([{ text: 'my answer', asUser: true }])
	// No turn runs here, so nothing holds the key up any longer.
	expect(await type($, 'proceed')).toEqual({ text: 'now S2.' })
})

test('the prompt of a command follows after the command, and waits until its turn has started', async () => {
	const sent: unknown[] = []
	const timers: (() => void)[] = []
	let start = (_: object) => {}
	const $ = {
		prompt: { submit: (prompt: unknown) => (sent.push(prompt), new Promise((resolve) => { start = resolve })) },
		session: { append: async () => (sent.push('section'), {}) },
		clock: { after: (_: number, run: () => void) => timers.push(run) },
	}
	stands({})
	await submitAs($ as never, true, { text: 'hello' }, () => sent.push('failed'))
	// The section comes first, because the first request of the turn has to carry it.
	expect(sent).toEqual(['section'])
	expect(live.sending).toBe(true)
	expect(timers).toHaveLength(1)
	timers[0]!()
	await settled()
	// With `consent`, Claude Code would answer before the turn, and a second command would skip a state.
	expect(sent).toEqual(['section', { text: 'hello' }])
	expect(live.sending).toBe(true)
	start({ text: '' })
	await settled()
	expect(live.sending).toBe(false)
	expect(sent).toHaveLength(2)
})

test('a dropped prompt counts as not sent, and the reason shows', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = guarded
	world.drops = 'a hook of yours'
	world.box = 'my answer'
	await type($, 'proceed')
	await world.clock.advance(1000)
	expect(world.box).toBe('my answer')
	expect(world.toasts.splice(0).join()).toMatch(/not sent.*a hook of yours/)
	world.box = ''
	// The failed prompt holds nobody up.
	expect(await type($, 'proceed')).toEqual({ text: 'now S2.' })
	await world.clock.advance(1000)
	expect(world.toasts.join()).toMatch(/did not start.*a hook of yours/)
})

test('a prompt box that cannot be cleared keeps the text, and no turn starts without it', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = () => SPEC
	world.fills = false
	world.box = 'my answer'
	expect(await type($, 'proceed')).toEqual({ text: 'now S2.' })
	await world.clock.advance(1000)
	expect(world.box).toBe('my answer')
	expect(world.sent).toEqual([])
	expect(world.toasts.join()).toContain('not sent')
})

test('text typed after the key press stays in the input, behind a returned text', async ($, on) => {
	const world = new World(on)
	await terminal($)
	const press = async () => {
		world.meanwhile = () => { world.box += ' and more'; world.meanwhile = () => undefined }
		world.script = () => SPEC
		world.box = 'my answer'
		await type($, 'proceed')
	}
	await press()
	expect(world.box).toBe(' and more')
	await world.clock.advance(1000)
	expect(world.sent.splice(0)).toEqual([{ text: 'my answer', asUser: true }])
	expect(world.box).toBe(' and more')
	world.refusesPrompts = true
	await press()
	await world.clock.advance(1000)
	expect(world.box).toBe('my answer\n and more')
	expect(world.toasts.splice(0).join()).toContain('not sent')
})

test('a text the human changes while the key works stays with them', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = () => SPEC
	world.box = 'my answer'
	world.meanwhile = () => { world.box = 'another answer' }
	await type($, 'proceed')
	await world.clock.advance(1000)
	expect(world.box).toBe('another answer')
	expect(world.sent).toEqual([])
	expect(world.toasts.join()).toContain('not sent')
})

test('the agent gets the state section once, and again after a change or a compaction', async ($, on) => {
	const world = new World(on)
	await terminal($)
	const sections = () => world.rowsSent().filter((row) => row.includes('section of')).length
	await submit($, 'one')
	await submit($, 'two')
	expect(sections()).toBe(1)
	expect(world.submitted).toEqual(['one', 'two'])
	world.script = () => ({ view: { section: 'section of S2' } })
	await submit($, 'three')
	expect(sections()).toBe(2)
	await loose($).session!.compact!({ trigger: 'manual', messages: [{ role: 'user', text: 'summary', toolUses: [], toolResults: [] }] })
	await submit($, 'four')
	expect(sections()).toBe(3)
})

test('the turn that an event of the human starts has the new state section from its first request on', async ($, on) => {
	const world = new World(on)
	await terminal($)
	await submit($, 'one')
	await loose($).turn!.start!({ text: 'one', turnId: 't' })
	await endTurn($, 't')
	for (const [state, box, expected] of [['S2', '', 'Go on in S2, as the workflow section says.'], ['S3', 'my answer', 'my answer']] as const) {
		world.script = () => ({ message: `Workflow: now ${state}.`, startsTurn: true, view: { mode: state, section: `section of ${state}` } })
		world.box = box
		await type($, 'proceed')
		await world.clock.advance(1000)
		expect(world.sent.at(-1)!.text).toBe(expected)
	}
	expect(world.knew).toEqual([['agent: S1', 'agent: S2'], ['agent: S1', 'agent: S2', 'agent: S3']])
	expect(world.sections()).toHaveLength(3)
})

test('an event during a turn reaches its next request, also when the helper fails', async ($, on) => {
	const world = new World(on)
	await terminal($)
	await submit($, 'one')
	await loose($).turn!.start!({ text: 'one', turnId: 't' })
	expect(world.sections()).toEqual(['agent: S1'])
	world.script = () => ({ message: 'Workflow: now in REPAIR mode.', memory: { off: false, repair: '', arrival: null }, view: { mode: 'repair', section: 'section of SREPAIR' } })
	await type($, 'workflow', 'repair')
	expect(world.sections()).toEqual(['agent: S1', 'agent: SREPAIR'])
	expect((await check($, 'Edit')).decision).toBe('allow')
	expect(world.sections()).toHaveLength(2)

	world.script = null
	await type($, 'workflow', 'repair')
	expect(world.rowsSent().at(-1)).toMatch(/replaces every earlier one.*REPAIR mode.*disk on fire/)
	expect((await check($, 'Edit')).decision).toBe('allow')
})

test('repair works in a session whose helper never answered', async ($, on) => {
	const world = new World(on)
	world.script = null
	await terminal($)
	expect((await check($, 'Edit')).decision).toBe('deny')
	expect((await type($, 'workflow', 'repair')).text).toMatch(/REPAIR mode.*disk on fire/)
	expect((await check($, 'Edit')).decision).toBe('allow')
})

test('a subagent has the state section from its first request on, and learns that it fires no event', async ($, on) => {
	const world = new World(on)
	await terminal($)
	await submit($, 'one')
	await loose($).turn!.start!({ text: 'one', turnId: 't' })
	await loose($).turn!.start!({ text: 'look around', turnId: 'u', agentId: 'sub' })
	expect(world.sections()).toEqual(['agent: S1', 'sub: S1'])
	expect(world.rowsSent().at(-1)).toContain('Only the agent the human talks to fires events')
	expect(world.rowsSent().at(0)).not.toContain('Only the agent the human talks to')
	await check($, 'Read', { agentId: 'sub' })
	expect(world.sections()).toHaveLength(2)

	world.script = () => ({ view: { section: 'section of S2' }, verdict: { decision: 'allow', reason: '' } })
	await Promise.all([check($, 'Read', { agentId: 'sub' }), check($, 'Grep', { agentId: 'sub' })])
	expect(world.sections().slice(2).sort()).toEqual(['agent: S2', 'sub: S2'])

	await loose($).session!.compact!({ trigger: 'auto', agentId: 'sub', messages: [{ role: 'user', text: 'summary', toolUses: [], toolResults: [] }] })
	expect(world.sections().slice(4)).toEqual(['sub: S2'])
	await loose($).turn!.start!({ text: 'something else', turnId: 'v', agentId: 'other' })
	expect(world.sections().slice(5)).toEqual(['other: S2'])
})

const RESET: Script = (question) =>
	question.kind === 'advance' ? { message: 'now S4', answer: { text: 'now S4', isError: false }, reset: 'the plan', view: { mode: 'S4', section: 'section of S4' } } : { view: { mode: 'S4', section: 'section of S4' }, verdict: { decision: 'allow', reason: '' } }

/** A turn in which the agent moves on to S4. `/compact` does what Claude Code's does, unless told otherwise. */
async function toS4($: Engine, world: World, end = {}): Promise<{ after: unknown[]; answer: any }> {
	const after: unknown[] = []
	if (world.runs.length === 0) {
		world.runs = async (command) => {
			if (command === 'compact') after.push(await loose($).session!.compact!({ trigger: 'manual', messages: [{ role: 'user', text: 'old', toolUses: [] }] }))
		}
	}
	await terminal($)
	await loose($).turn!.start!({ turnId: 'plan', prompt: 'go' })
	world.script = RESET
	const answer = await loose($).tool!.run!({ tool: 'workflow_advance', state: 'S4', tool_use_id: 'advance' })
	expect(await check($, 'Read')).toMatchObject({ decision: 'deny' })
	expect(await check($, 'Read', { agentId: 'helper' })).toMatchObject({ decision: 'allow' })
	expect(after).toEqual([])
	expect(world.last.turnRuns).toBe(true)
	await endTurn($, 'plan', { isAborted: false, ...end })
	await world.clock.advance(1000)
	return { after, answer }
}

test('the way to S4 ends the turn, puts the plan in the place of the conversation and starts the next turn', async ($, on) => {
	const world = new World(on)
	const { after, answer } = await toS4($, world)
	expect(JSON.stringify(answer)).toContain('End your turn')
	// An empty message of the agent: nothing in the conversation counts as typed by the human.
	expect(after).toEqual([{ messages: [{ role: 'assistant', text: '', toolUses: [] }] }])
	// The kit draws no screen: the command stands for the compaction lines Claude Code shows for it.
	expect(world.commands.filter((command) => command === 'compact')).toHaveLength(1)
	const rows = world.appended.appended().filter(({ agentId }) => agentId === undefined).map(({ message }) => JSON.stringify(message)).filter((row) => /the plan|section of S4/.test(row))
	// The last requests before the reset read the new state too, and the reset takes that section away.
	expect(rows).toHaveLength(3)
	expect(rows[0]).toContain('section of S4')
	expect(rows[1]).toContain('the plan')
	expect(rows[2]).toContain('section of S4')
	expect(world.sent.length).toBe(1)
	expect(world.sent[0]!.text).toContain('now S4')
	expect(world.sent[0]!.asUser).toBe(false)
	expect(await check($, 'Read')).toMatchObject({ decision: 'allow' })
	await endTurn($, 'build', { isAborted: false })
	await world.clock.advance(1000)
	expect(after.length).toBe(1)
	expect(world.sent.length).toBe(1)
})

test('an interrupted turn resets the model context as well, and starts no turn', async ($, on) => {
	const world = new World(on)
	const { after } = await toS4($, world, { isAborted: true, reason: 'aborted' })
	expect(after.length).toBe(1)
	expect(world.sent).toEqual([])
	expect(await check($, 'Read')).toMatchObject({ decision: 'allow' })
})

for (const [how, runs] of [['fails', async () => { throw new Error('no compaction today') }], ['asks nobody', async () => undefined]] as const) {
	test(`a reset whose compaction ${how} leads to repair mode`, async ($, on) => {
		const world = new World(on)
		world.runs = async (_command) => runs()
		await toS4($, world)
		expect(world.rowsSent().join()).toMatch(/REPAIR mode.*could not be reset/)
		expect(await check($, 'Read')).toMatchObject({ decision: 'allow' })
		expect(world.sent).toEqual([])
	})
}

test('a reset that is due while Claude Code compacts on its own gives the plan to the same turn', async ($, on) => {
	const world = new World(on)
	await terminal($)
	await loose($).turn!.start!({ turnId: 'plan', text: 'go' })
	world.script = RESET
	await loose($).tool!.run!({ tool: 'workflow_advance', state: 'S4', tool_use_id: 'advance' })
	const old = { messages: [{ role: 'user', text: 'old', toolUses: [] }] }
	expect(await loose($).session!.compact!({ trigger: 'precompute', ...old })).toMatchObject(old)
	expect(world.rowsSent().join()).not.toContain('the plan')
	expect(await loose($).session!.compact!({ trigger: 'auto', ...old })).toEqual({ messages: [{ role: 'assistant', text: '', toolUses: [] }] })
	expect(world.rowsSent().filter((row) => row.includes('the plan'))).toHaveLength(1)
	expect(world.rowsSent().at(-1)).toContain('section of S4')
	await endTurn($, 'plan', { isAborted: false })
	await world.clock.advance(1000)
	expect(world.commands).not.toContain('compact')
	expect(world.rowsSent().filter((row) => row.includes('the plan'))).toHaveLength(1)
	expect(world.sent).toHaveLength(1)
})

test('off or repair before the reset: nothing sends the agent on', async ($, on) => {
	const world = new World(on)
	let compacted = 0
	world.runs = async (command) => { if (command === 'compact') { compacted += 1; await loose($).session!.compact!({ trigger: 'manual', messages: [] }) } }
	await terminal($)
	for (const [word, memory, resets] of [['disable', { off: true, repair: null, arrival: null }, 0], ['repair', { off: false, repair: '', arrival: null }, 1]] as const) {
		world.script = () => ({ memory: { off: false, repair: null, arrival: null } })
		await type($, 'workflow', 'enable')
		await loose($).turn!.start!({ turnId: word, text: 'go' })
		world.script = RESET
		await loose($).tool!.run!({ tool: 'workflow_advance', state: 'S4', tool_use_id: 'advance' })
		world.script = () => ({ memory, message: `Workflow: ${word}.`, view: { mode: word, section: `section of S_${word}` } })
		await type($, 'workflow', word)
		if (word === 'repair') expect(world.sections().at(-1)).toBe('agent: S_repair')
		await endTurn($, word, { isAborted: false })
		await world.clock.advance(1000)
		expect(compacted).toBe(resets)
		expect(world.sent).toEqual([])
	}
	expect(await check($, 'Read')).toMatchObject({ decision: 'allow' })
})

test('S7 takes a choice and no text, and the selector comes back', async ($, on) => {
	const world = new World(on)
	world.script = () => ({ view: NOTES })
	await terminal($)
	const reopened = () => {
		const again = world.open.has('workflow-selector')
		world.open.clear()
		return again
	}
	expect(reopened()).toBe(true)
	expect(await submit($, 'hello')).toHaveProperty('drop')
	expect(reopened()).toBe(true)
	expect(await edit($, '', 'h')).toEqual({ text: '', cursor: 0 })
	await world.clock.advance(0)
	expect(world.open.has('workflow-selector')).toBe(true)
	// With the keyboard, it would take the Enter that ends the text for a choice.
	expect(world.focused.has('workflow-selector')).toBe(false)
	expect(reopened()).toBe(true)
	expect(world.toasts.at(-1)).toContain('Enter moves to the selector')
	expect(await edit($, '', '/')).toMatchObject({ text: '/' })
	expect(await edit($, '', '!ls')).toEqual({ text: '', cursor: 0 })
	expect(world.submitted).toHaveLength(0)

	let ui = await $.ui.mount(pane('workflow-selector'))
	expect((await ui.find({ type: 'Select' }))?.props.options).toMatchObject([{ label: 'back to aligning' }, { label: 'switch' }])
	const pick = () => $.ui.select({ plugin: 'workflow', key: 'choice', value: 'human: done reflecting' })
	world.script = () => ({ notices: [{ text: 'Refused.', tone: 'error' }], view: NOTES })
	world.open.clear()
	await pick()
	expect(world.last.question).toEqual({ kind: 'choose', event: 'human: done reflecting' })
	expect(world.open.has('workflow-notice')).toBe(false)
	expect(reopened()).toBe(true)
	await ui.unmount()
	ui = await $.ui.mount(pane('workflow-selector'))
	expect(await ui.find({ type: 'Text', text: 'Refused.' })).toBeDefined()
	world.script = () => ({ message: 'Workflow: now S1.' })
	await pick()
	expect(world.open.has('workflow-selector')).toBe(false)
	expect(world.rowsSent().join()).toContain('now S1')
	await ui.unmount()
	expect(await submit($, 'hello')).toMatchObject({ text: 'hello' })
})

test('after S7 the agent reads the messages in the order of the events, and the new state last', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = () => ({ message: 'Workflow: now S7.', view: NOTES })
	// Claude Code would put the answer of the command behind every row of the mod.
	expect(await type($, 'proceed')).toEqual({})
	const ui = await $.ui.mount(pane('workflow-selector'))
	world.script = () => ({ message: 'Workflow: now S1.' })
	await $.ui.select({ plugin: 'workflow', key: 'choice', value: 'human: done reflecting' })
	await ui.unmount()
	world.script = () => ({})
	await submit($, 'hello')
	const read = world.rowsSent().filter((row) => row.includes('"user"')).flatMap((row) => /now S\d|section of S\d/.exec(row) ?? [])
	expect(read).toEqual(['now S7', 'now S1', 'section of S1'])
	const shown = world.rowsSent().filter((row) => row.includes('workflow.event')).flatMap((row) => /now S\d/.exec(row) ?? [])
	expect(shown).toEqual(['now S7', 'now S1'])
})

test('/workflow alone shows the report in a pane', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = () => ({ report: 'section of S1' })
	expect(await type($, 'workflow')).toEqual({})
	expect(world.open.has('workflow-report')).toBe(true)
	const ui = await $.ui.mount(pane('workflow-report'))
	expect((await ui.find({ type: 'Text' }))?.text).toBe('section of S1')
	await ui.unmount()
})

test('a rewind asks first, and is refused with the reason or when nobody can tell', async ($, on) => {
	const world = new World(on)
	world.rows = ['a', 'b', 'c'].map((id) => ({ uuid: id, handle: id }))
	await terminal($)
	const passed = { skip: 'by Claude Code' }
	const rewind = () => loose($).session!.load!({ id: 'me', messages: world.rows.slice(0, 1) })
	world.script = () => ({ refusal: 'An event lies after that.' })
	expect(await rewind()).toEqual({ skip: 'An event lies after that.' })
	expect(world.last.question).toEqual({ kind: 'rewind', known: ['a', 'b', 'c'], kept: ['a'] })
	world.script = null
	expect(await rewind()).toHaveProperty('skip')
	expect(world.loaded).toHaveLength(0)
	world.script = () => ({})
	expect(await rewind()).toEqual(passed)
	const asked = world.requests.length
	expect(await loose($).session!.load!({ id: 'other' })).toEqual(passed)
	expect(world.requests).toHaveLength(asked)
	world.script = null
	await type($, 'workflow', 'disable')
	expect(await loose($).session!.load!({ id: 'other', messages: [] })).toEqual(passed)
})

test('/proceed s loads the owner after the command, and says so when that fails', async ($, on) => {
	const world = new World(on)
	await terminal($)
	const arrival = { sessionId: 'owner', scope: 'project', id: 1 } as const
	world.script = (question, { memory }) => (question.kind === 'command' ? { travel: 'owner', memory: { ...memory, arrival } } : {})
	expect(await type($, 'proceed', 's')).toEqual({})
	expect(world.loaded).toHaveLength(0)
	await world.clock.advance(1000)
	expect(world.loaded).toEqual(['owner'])
	expect(world.toasts).toEqual(['The session did not change: by Claude Code'])
	await check($, 'Read')
	expect(world.last.memory.arrival).toBeNull()
})

test('what the harness says on its own reaches the human and the agent', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.session = 'owner'
	world.script = () => ({ message: 'Workflow: here is S3.' })
	await world.clock.advance(2000)
	expect(world.last).toMatchObject({ sessionId: 'owner', transcript: '/transcripts/owner.jsonl' })
	const rows = world.appended.appended().filter((row) => JSON.stringify(row).includes('here is S3'))
	expect(rows.map(({ message }) => message.type)).toEqual(['system', 'user'])
})

test('background work reaches the gate, from its start to its end', async ($, on) => {
	const world = new World(on)
	await terminal($)
	const busy = async () => {
		await check($, 'Read')
		return world.last.backgroundWork
	}
	const call = async (tool: string, result: unknown) => {
		world.result = result
		world.beneath = { decision: 'allow' }
		await loose($).tool!.call!({ tool, tool_use_id: 'call' })
	}
	expect(await busy()).toBe(false)
	await call('Bash', { backgroundTaskId: 'b1' })
	expect(await busy()).toBe(true)
	await submit($, '<task-notification><task-id>b1</task-id><event>line</event></task-notification>', { kind: 'task-notification' })
	expect(await busy()).toBe(true)
	await submit($, '<task-notification><task-id>b1</task-id><status>completed</status></task-notification>', { kind: 'task-notification' })
	expect(await busy()).toBe(false)
	await call('Monitor', { taskId: 'm1' })
	expect(await busy()).toBe(true)
	await call('TaskStop', { task_id: 'm1' })
	expect(await busy()).toBe(false)
	world.agents = [{ id: 'a1', status: 'running' }]
	expect(await busy()).toBe(true)
	world.agents = [{ id: 'a1', status: 'completed' }]
	expect(await busy()).toBe(false)
	await call('Bash', { backgroundTaskId: 'killed' })
	await loose($).classic!.Stop!({ stop_hook_active: false, background_tasks: [] })
	expect(await busy()).toBe(false)
	await loose($).classic!.Stop!({ stop_hook_active: false, background_tasks: [{ id: 'b2', type: 'shell', status: 'running', description: '' }] })
	expect(await busy()).toBe(true)
})

test('the helper hears whether a turn runs, and gets one question at a time', async ($, on) => {
	const world = new World(on)
	await terminal($)
	await loose($).turn!.start!({ text: 'x', turnId: 't' })
	await loose($).turn!.start!({ text: 'x', turnId: 'u', agentId: 'sub' })
	await endTurn($, 'u', { agentId: 'sub' })
	await type($, 'proceed')
	expect(world.last.turnRuns).toBe(true)
	await endTurn($, 't')
	await Promise.all([check($, 'Read'), check($, 'Edit'), type($, 'proceed')])
	expect(world.last.turnRuns).toBe(false)
	expect(world.overlapped).toBe(false)
})

test('the badge follows other sessions, and asks only after a change', async ($, on) => {
	const world = new World(on)
	await terminal($)
	await world.clock.advance(2000)
	const asked = world.requests.length
	await world.clock.advance(6000)
	expect(world.requests).toHaveLength(asked)
	world.stamp = 2
	await world.clock.advance(2000)
	expect(world.requests).toHaveLength(asked + 1)
	world.session = 'cleared'
	await world.clock.advance(2000)
	expect(world.last.sessionId).toBe('cleared')
})

test('/reload-plugins ends off and repair', async ($, on) => {
	const world = new World(on)
	await terminal($)
	world.script = null
	await type($, 'workflow', 'repair')
	await type($, 'workflow', 'disable')
	world.script = () => ({ verdict: { decision: 'deny', reason: 'not in S1' } })
	expect(await type($, 'reload-plugins')).toMatchObject({ text: 'by Claude Code' })
	expect(world.last.memory).toEqual({ off: false, repair: null, arrival: null })
	expect((await check($, 'Edit')).decision).toBe('deny')
})

test('in plan mode the human reads what to do: at the start and on turning the workflow on', async ($, on) => {
	const world = new World(on)
	world.mode = 'plan'
	await terminal($)
	expect(world.toasts).toHaveLength(1)
	expect(world.toasts[0]).toMatch(/\/workflow disable, leave plan mode, then \/workflow enable/)
	const switchTo = (off: boolean): Script => () => ({ memory: { off, repair: null, arrival: null }, message: 'Workflow: switched.' })
	world.script = switchTo(true)
	await type($, 'workflow', 'disable')
	expect(world.toasts).toHaveLength(1)
	world.script = switchTo(false)
	await type($, 'workflow', 'enable')
	expect(world.toasts).toHaveLength(2)
})
