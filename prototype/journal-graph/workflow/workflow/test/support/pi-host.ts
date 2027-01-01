/**
 * The plugin inside the real pi runtime: real agent loop, tools, hooks and session files. Only the
 * model is scripted and only the terminal is a recording fake.
 *
 * One host stands for one pi process. Several hosts on one project are several processes.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	type AgentSessionRuntime,
	CustomEditor,
	createAgentSessionFromServices,
	createAgentSessionRuntime,
	createAgentSessionServices,
	type ExtensionContext,
	type ExtensionUIContext,
	ModelRuntime,
	SessionManager,
} from "@earendil-works/pi-coding-agent";
import {
	type FauxResponseFactory,
	fauxAssistantMessage,
	fauxProvider,
	fauxText,
	fauxToolCall,
	getCurrentSystemPrompt,
	getCurrentTools,
} from "@earendil-works/pi-ai";
import { newMemory } from "../../src/harness/memory.ts";
import { BADGE_SLOT, type BadgeSlot } from "../../src/pi/badge.ts";
import { stateSection } from "../../src/harness/state-section.ts";
import { SESSION_ENTRY, type SessionEntry } from "../../src/pi/session-entry.ts";
import { PLUGIN_ROOT, type Project } from "./project.ts";

export { fauxToolCall as call, stateSection };

const MEMORY = Symbol.for("pi-workflow.memory");

/** One request the model got, as the model sees it. */
export interface ModelRequest {
	/** Every state section in the conversation, the latest first: that one counts. */
	sections: string[];
	/** The leading system message, which should never change. */
	system: string;
	tools: string[];
	/** Role and text of each message after the system prompt. */
	messages: { role: string; text: string }[];
}

export type Step = string | ReturnType<typeof fauxToolCall>[] | ((request: ModelRequest) => Promise<string | ReturnType<typeof fauxToolCall>[]>);

export class FakeUi {
	notifications: { text: string; tone: string | undefined }[] = [];
	/** Dialogs with a list that were shown. */
	selects: { title: string; options: string[] }[] = [];
	/** Answers to coming lists; without one the list stays open until `answer()`. */
	private waiting: ((choice: string | undefined) => void)[] = [];
	/** What the plugin draws into the border in this pi process. */
	readonly badge: BadgeSlot = { draw: null, label: null, editor: null };
	confirms: { title: string; message: string }[] = [];
	confirmAnswer = false;
	/** Dialogs with a component: what they showed. */
	screens: string[] = [];
	/** Keys pressed on the next component dialogs. */
	keys: string[] = [];
	editorText = "";
	/** How often the plugin asked for the editor to be drawn again, once `border()` has drawn it. */
	redraws = 0;
	/** The human is typing when a dialog opens: its keys follow at once. */
	typesAhead = false;
	rows = 40;

	get openSelects(): number {
		return this.waiting.length;
	}

	/** pi loses the open dialogs without answering them, as its `/reload` does. */
	drop(): void {
		this.waiting = [];
	}

	/** Chooses in the open list; undefined dismisses it. */
	async answer(choice: string | undefined): Promise<void> {
		const answer = this.waiting.shift();
		if (!answer) throw new Error("no list is open");
		answer(choice);
		await settle();
	}

	readonly theme = { style: (text: string) => text, fg: (_colour: string, text: string) => text };

	context(): ExtensionUIContext {
		const known: Record<string, unknown> = {
			theme: this.theme,
			notify: (text: string, tone?: string) => this.notifications.push({ text, tone }),
			select: (title: string, options: string[], dialog?: { signal?: AbortSignal }) => {
				this.selects.push({ title, options });
				return new Promise((resolve) => {
					this.waiting.push(resolve);
					dialog?.signal?.addEventListener("abort", () => {
						this.waiting = this.waiting.filter((each) => each !== resolve);
						resolve(undefined);
					});
				});
			},
			confirm: async (title: string, message: string) => {
				this.confirms.push({ title, message });
				return this.confirmAnswer;
			},
			custom: (factory: (...args: unknown[]) => { render(width: number): string[]; handleInput(data: string): void }) =>
				new Promise((resolve) => {
					let done = false;
					const screen = { terminal: { rows: this.rows }, requestRender() {} };
					const component = factory(screen, this.theme, {}, (value: unknown) => {
						done = true;
						resolve(value);
					});
					this.screens.push(component.render(100).join("\n"));
					const clock = Date.now;
					if (!this.typesAhead) Date.now = () => clock() + 1000;
					while (!done && this.keys.length > 0) {
						component.handleInput(this.keys.shift()!);
						this.screens[this.screens.length - 1] = component.render(100).join("\n");
					}
					Date.now = clock;
				}),
			onTerminalInput: () => () => undefined,
			getEditorText: () => this.editorText,
			setEditorText: (text: string) => {
				this.editorText = text;
			},
		};
		return new Proxy(known, { get: (target, key) => (key in target ? target[key as string] : () => undefined) }) as unknown as ExtensionUIContext;
	}

	/** The editor's bottom border, with the style each piece of text got. */
	border(width = 60): { line: string; styles: { text: string; style: unknown }[] } {
		const styles: { text: string; style: unknown }[] = [];
		(globalThis as Record<symbol, unknown>)[BADGE_SLOT] = this.badge;
		const original = this.theme.style;
		this.theme.style = ((text: string, style: unknown) => {
			styles.push({ text, style });
			return text;
		}) as typeof original;
		const editor = new CustomEditor({ requestRender: () => (this.redraws += 1) } as never, { borderColor: (text: string) => text } as never, {} as never);
		const line = (editor as unknown as { renderBottomBorder(width: number, hidden: number): string }).renderBottomBorder(width, 0);
		this.theme.style = original;
		return { line, styles };
	}
}

export interface HostOptions {
	mode?: ExtensionContext["mode"];
	/** Resume this session file. */
	resume?: string;
	/** `PI_WORKFLOW` of this process. */
	env?: string;
	/** Extra extension files, loaded after the plugin. */
	extensions?: string[];
	/** The same, loaded before it. */
	extensionsBefore?: string[];
	/** Tools active before the plugin starts, in place of pi's default. */
	tools?: string[];
}

const running = new Set<PiHost>();

export async function settle(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 1));
	for (let round = 0; round < 5; round += 1) await new Promise((resolve) => setImmediate(resolve));
}

export class PiHost {
	readonly ui = new FakeUi();
	readonly requests: ModelRequest[] = [];
	readonly errors: string[] = [];
	readonly stderr: string[] = [];
	private readonly project: Project;
	private readonly options: HostOptions;
	private readonly faux = fauxProvider();
	/** The memory of this pi process. */
	private memory = newMemory();
	private runtime!: AgentSessionRuntime;

	private constructor(project: Project, options: HostOptions) {
		this.project = project;
		this.options = options;
	}

	static async start(project: Project, options: HostOptions = {}): Promise<PiHost> {
		const host = new PiHost(project, options);
		await host.inProcess(() => host.boot());
		running.add(host);
		return host;
	}

	private async boot(): Promise<void> {
		const { project, options } = this;
		const modelRuntime = await ModelRuntime.create({
			authPath: join(project.agentDir, "auth.json"),
			modelsPath: null,
			refreshOnCreate: false,
			allowModelNetwork: false,
		} as Parameters<typeof ModelRuntime.create>[0]);
		modelRuntime.registerNativeProvider(this.faux.provider);
		this.runtime = await createAgentSessionRuntime(
			async ({ cwd, agentDir, sessionManager, sessionStartEvent }) => {
				const services = await createAgentSessionServices({
					cwd,
					agentDir,
					modelRuntime,
					resourceLoaderOptions: {
						additionalExtensionPaths: [...(options.extensionsBefore ?? []), PLUGIN_ROOT, ...(options.extensions ?? [])],
						noSkills: true,
						noPromptTemplates: true,
						noThemes: true,
						noContextFiles: true,
					},
				});
				const created = await createAgentSessionFromServices({
					services,
					sessionManager,
					...(sessionStartEvent ? { sessionStartEvent } : {}),
					model: this.faux.getModel(),
					...(options.tools && !options.resume ? { tools: options.tools } : {}),
				});
				return { ...created, services, diagnostics: services.diagnostics };
			},
			{
				cwd: project.dir,
				agentDir: project.agentDir,
				sessionManager: options.resume ? SessionManager.open(options.resume) : SessionManager.create(project.dir),
			},
		);
		this.runtime.setRebindSession(() => this.bind());
		await this.bind();
	}

	private async bind(): Promise<void> {
		const { runtime } = this;
		const mode = this.options.mode ?? "tui";
		const session = runtime.session;
		await session.bindExtensions({
			mode,
			...(mode === "tui" || mode === "rpc" ? { uiContext: this.ui.context() } : {}),
			commandContextActions: {
				waitForIdle: () => session.waitForIdle(),
				newSession: (options) => runtime.newSession(options),
				fork: (entry, options) => runtime.fork(entry, options),
				navigateTree: (target, options) => session.navigateTree(target, options),
				switchSession: (path, options) => runtime.switchSession(path, options),
				reload: () => session.reload(),
			},
			onError: (error) => this.errors.push(`${error.event}: ${error.error}`),
		});
		await settle();
	}

	/** Runs code as this pi process: its memory, its environment, its stderr. */
	async inProcess<T>(run: () => Promise<T>): Promise<T> {
		(globalThis as Record<symbol, unknown>)[MEMORY] = this.memory;
		(globalThis as Record<symbol, unknown>)[BADGE_SLOT] = this.ui.badge;
		process.env.PI_CODING_AGENT_DIR = this.project.agentDir;
		process.env.WORKFLOW_DIR = this.project.storeDir;
		if (this.options.env === undefined) delete process.env.PI_WORKFLOW;
		else process.env.PI_WORKFLOW = this.options.env;
		const original = console.error;
		console.error = (...args: unknown[]) => {
			this.stderr.push(args.join(" "));
		};
		try {
			return await run();
		} finally {
			console.error = original;
		}
	}

	get session() {
		return this.runtime.session;
	}

	get sessionFile(): string {
		return this.session.sessionFile!;
	}

	/** Scripts the model's next answers. */
	script(...steps: Step[]): this {
		this.faux.appendResponses(
			steps.map((step): FauxResponseFactory => async (context) => {
				const request: ModelRequest = {
					sections: context.messages
						.filter((message) => message.role !== "system")
						.flatMap((message) => [...textOf(message.content).matchAll(/<workflow>\nThis workflow section replaces every earlier one\.\n\n([\s\S]*?)\n<\/workflow>/g)].map((match) => match[1]!))
						.reverse(),
					system: getCurrentSystemPrompt(context.messages),
					tools: getCurrentTools(context.messages).map((tool) => tool.name),
					messages: context.messages.filter((message) => message.role !== "system").map((message) => ({ role: message.role, text: textOf(message.content) })),
				};
				this.requests.push(request);
				const answer = typeof step === "function" ? await step(request) : step;
				return fauxAssistantMessage(typeof answer === "string" ? [fauxText(answer)] : answer);
			}),
		);
		return this;
	}

	/** Types text or a command and submits it, then waits until pi is idle again. */
	async type(text: string): Promise<void> {
		await this.typeDuringTurn(text);
		await this.idle();
	}

	/** Types without waiting for the turn to end. */
	async typeDuringTurn(text: string): Promise<void> {
		await this.inProcess(async () => {
			await this.session.prompt(text, this.session.isIdle ? undefined : { streamingBehavior: "steer" });
			await settle();
		});
	}

	/** Presses a registered shortcut with text in the input. */
	async press(key: string, text = ""): Promise<void> {
		this.ui.editorText = text;
		await this.pressDuringTurn(key);
		await this.idle();
	}

	async pressDuringTurn(key: string): Promise<void> {
		await this.inProcess(async () => {
			const runner = this.session.extensionRunner;
			const shortcut = runner.getShortcuts({} as never).get(key as never);
			if (!shortcut) throw new Error(`no shortcut ${key}`);
			await shortcut.handler(runner.createContext());
			await settle();
		});
	}

	async idle(): Promise<void> {
		await this.inProcess(async () => {
			await settle();
			await this.session.waitForIdle();
			await settle();
		});
	}

	async newSession(): Promise<void> {
		await this.inProcess(() => this.runtime.newSession());
		await settle();
	}

	async switchTo(file: string): Promise<void> {
		await this.inProcess(() => this.runtime.switchSession(file));
		await settle();
	}

	async fork(entryId: string): Promise<void> {
		await this.inProcess(() => this.runtime.fork(entryId, { position: "at" }));
		await settle();
	}

	async reload(): Promise<void> {
		await this.inProcess(() => this.session.reload());
		await settle();
	}

	/** Ends this process and starts pi again on the same session. */
	async restart(options: HostOptions = {}): Promise<PiHost> {
		const resume = this.sessionFile;
		await this.stop();
		return PiHost.start(this.project, { ...this.options, ...options, resume });
	}

	async stop(): Promise<void> {
		running.delete(this);
		await this.inProcess(() => this.runtime.dispose());
	}

	/** What the plugin stored last in the session file. */
	get stored(): SessionEntry {
		const entries = this.session.sessionManager.getEntries();
		const entry = entries.findLast((each) => each.type === "custom" && each.customType === SESSION_ENTRY);
		return (entry as unknown as { data: SessionEntry }).data;
	}

	/** `S3`, for the current scope. */
	get state(): string {
		return this.stored.places[this.stored.current].state;
	}

	/** What the plugin has said in the transcript, beside the texts for the agent. */
	get said(): string[] {
		return this.session.sessionManager
			.getEntries()
			.filter((entry) => entry.type === "custom_message" && entry.customType === "workflow")
			.map((entry) => {
				const message = entry as unknown as { content: string; display: boolean };
				if (!message.display) throw new Error("a hidden message");
				return message.content;
			});
	}

	get tools(): string[] {
		return this.session.getActiveToolNames().sort();
	}

	get lastRequest(): ModelRequest {
		const request = this.requests.at(-1);
		if (!request) throw new Error("the model got no request");
		return request;
	}

	/** Whether pi is in repair mode with this session, and why. */
	get repair(): string | null {
		return this.memory.repair.get(this.session.sessionId) ?? null;
	}

	/** The results of a tool, oldest first. */
	results(tool: string): { text: string; isError: boolean }[] {
		return this.session.messages
			.filter((message) => message.role === "toolResult" && message.toolName === tool)
			.map((message) => {
				const result = message as unknown as { content: { text?: string }[]; isError: boolean };
				return { text: textOf(result.content), isError: result.isError };
			});
	}

	entriesOnDisk(): string[] {
		return readFileSync(this.sessionFile, "utf8").trim().split("\n");
	}
}

/** Stops every host a test left running. */
export async function stopAll(): Promise<void> {
	for (const host of [...running]) await host.stop();
}

function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	return Array.isArray(content) ? content.map((part) => (part as { text?: string }).text ?? "").join("") : "";
}
