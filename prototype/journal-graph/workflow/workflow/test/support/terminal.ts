/**
 * pi's real interactive mode on a simulated terminal, with a scripted model: real editor, dialogs,
 * keys and `/reload`. `pi-host.ts` is faster and enough wherever the screen does not matter.
 *
 * It reads a few of pi's private fields, so a pi update may break it without breaking the plugin.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	createAgentSessionFromServices,
	createAgentSessionRuntime,
	createAgentSessionServices,
	initTheme,
	InteractiveMode,
	ModelRuntime,
	SessionManager,
} from "@earendil-works/pi-coding-agent";
import { fauxAssistantMessage, fauxProvider, fauxText, type fauxToolCall } from "@earendil-works/pi-ai";
import type { SessionEntry } from "../../src/pi/session-entry.ts";
import { PLUGIN_ROOT, type Project } from "./project.ts";

export const KEY = { enter: "\r", escape: "\u001b[27u", up: "\u001b[A", down: "\u001b[B", superP: "\u001b[112;9u", ctrlAltP: "\u001b[112;7u", ctrlC: "\u0003" };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const CODES = /\u001b\[[0-9;:?<>=]*[A-Za-z~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b_[^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
export const plain = (line: string) => line.replace(CODES, "");

class SimulatedTerminal {
	kittyProtocolActive = true;
	input: (data: string) => void = () => {};
	columns: number;
	rows: number;
	constructor(columns: number, rows: number) {
		this.columns = columns;
		this.rows = rows;
	}
	start(input: (data: string) => void): void {
		this.input = input;
	}
	async drainInput(): Promise<void> {}
	stop(): void {}
	write(): void {}
	moveBy(): void {}
	hideCursor(): void {}
	showCursor(): void {}
	clearLine(): void {}
	clearFromCursor(): void {}
	clearScreen(): void {}
	setTitle(): void {}
	setProgress(): void {}
	setProgramStatus(): void {}
}

export interface TerminalOptions {
	columns?: number;
	rows?: number;
	tuiMode?: "fullscreen" | "regular";
	/** Extensions loaded before the plugin. */
	before?: string[];
	/** Extensions loaded after the plugin. */
	after?: string[];
	resume?: string;
}

export class Terminal {
	private readonly faux = fauxProvider();
	private screenDevice!: SimulatedTerminal;
	private runtime!: Awaited<ReturnType<typeof createAgentSessionRuntime>>;
	/** pi's interactive mode, private fields included. */
	// biome-ignore lint: private fields of pi
	private mode: any;

	static async start(project: Project, options: TerminalOptions = {}): Promise<Terminal> {
		const terminal = new Terminal();
		await terminal.boot(project, options);
		return terminal;
	}

	private async boot(project: Project, options: TerminalOptions): Promise<void> {
		process.env.PI_CODING_AGENT_DIR = project.agentDir;
		process.env.WORKFLOW_DIR = project.storeDir;
		process.env.PI_OFFLINE = "1";
		process.env.PI_SKIP_VERSION_CHECK = "1";
		writeFileSync(
			join(project.agentDir, "settings.json"),
			JSON.stringify({ tuiMode: options.tuiMode ?? "fullscreen", theme: "dark", quietStartup: true }),
		);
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
						additionalExtensionPaths: [...(options.before ?? []), PLUGIN_ROOT, ...(options.after ?? [])],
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
				});
				return { ...created, services, diagnostics: services.diagnostics };
			},
			{
				cwd: project.dir,
				agentDir: project.agentDir,
				sessionManager: options.resume ? SessionManager.open(options.resume) : SessionManager.create(project.dir),
			},
		);
		this.screenDevice = new SimulatedTerminal(options.columns ?? 100, options.rows ?? 40);
		initTheme("dark", false);
		this.mode = new InteractiveMode(this.runtime, { terminal: this.screenDevice } as never);
		void this.mode.run();
		await sleep(500);
	}

	script(...steps: (string | ReturnType<typeof fauxToolCall>[])[]): this {
		this.faux.appendResponses(steps.map((step) => async () => fauxAssistantMessage(typeof step === "string" ? [fauxText(step)] : step)));
		return this;
	}

	async settle(ms = 60): Promise<void> {
		await sleep(ms);
		const idle = this.runtime.session.waitForIdle().then(() => true);
		if (!(await Promise.race([idle, sleep(5000)]))) throw new Error(`the agent does not finish\n${this.screen().join("\n")}`);
		await sleep(ms);
	}

	/** Presses keys without waiting between them. */
	async press(...keys: string[]): Promise<void> {
		for (const key of keys) this.screenDevice.input(key);
		await sleep(60);
	}

	/** Types text and submits it, like a human who reads no completion list. */
	async type(text: string): Promise<void> {
		await this.press(...text);
		if (this.mode.editor.isShowingAutocomplete()) await this.press(KEY.escape);
		await this.press(KEY.enter);
		await this.settle();
	}

	/** Reloads pi's extensions as `/reload` does. In `S7` the human cannot type that, but another extension can do it. */
	async reload(): Promise<void> {
		await this.mode.handleReloadCommand();
		await this.settle();
	}

	/** Waits until something is on the screen. */
	async until(words: string): Promise<void> {
		for (let round = 0; round < 60 && !this.screen().some((line) => line.includes(words)); round += 1) await sleep(50);
		if (!this.screen().some((line) => line.includes(words))) throw new Error(`never on the screen: ${words}\n${this.screen().join("\n")}`);
	}

	/** What the human sees, line by line. */
	screen(): string[] {
		this.mode.renderer.renderNow();
		const { previousScreen, previousLines } = this.mode.renderer;
		return ((previousScreen ?? previousLines ?? []) as string[]).map(plain);
	}

	/** The place of the input, where the editor or a dialog is, as it is drawn. */
	slot(width = this.screenDevice.columns): string[] {
		return (this.mode.editorContainer.render(width) as string[]).map(plain);
	}

	get dialogOpen(): boolean {
		return this.mode.extensionDialogs.length > 0;
	}

	get editor(): { getText(): string; setText(text: string): void; render(width: number): string[]; handleInput(data: string): void; constructor: { name: string } } {
		return this.mode.editor;
	}

	get state(): string {
		const entry = this.runtime.session.sessionManager
			.getEntries()
			.findLast((each) => each.type === "custom" && each.customType === "workflow-session") as { data: SessionEntry } | undefined;
		if (!entry) throw new Error("the plugin has stored no state");
		return entry.data.places[entry.data.current].state;
	}

	get sessionFile(): string {
		return this.runtime.session.sessionFile!;
	}

	get userTexts(): string[] {
		return this.runtime.session.messages
			.filter((message) => message.role === "user")
			.map(({ content }) => (typeof content === "string" ? content : content.map((part) => ("text" in part ? part.text : "")).join("")));
	}

	/** What the human reads in the transcript when a command of pi itself runs. */
	get transcript(): string {
		return (this.mode.chatContainer.render(this.screenDevice.columns) as string[]).map(plain).join("\n");
	}

	get lastTool(): { text: string; isError: boolean } {
		const message = this.runtime.session.messages.findLast((each) => each.role === "toolResult")!;
		return { text: message.content.map((part) => ("text" in part ? part.text : "")).join(""), isError: message.isError };
	}

	/** Interrupts the turn from outside, as an rpc client or another extension can. */
	async interrupt(): Promise<void> {
		await this.runtime.session.abort();
		await sleep(60);
	}

	async stop(): Promise<void> {
		if (this.dialogOpen) await this.press(KEY.escape);
		this.mode.stop();
		await this.runtime.dispose();
	}
}
