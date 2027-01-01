/** SPEC: harness.md, Shell approval. The human approves or denies with a single key. */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { matchesKey, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { withBadge } from "./badge.ts";

export interface Request {
	title: string;
	/** Label and text, for example the command and why it is safe. */
	facts: readonly (readonly [string, string])[];
}

/** `none` when nobody answered: no dialog, or the turn was interrupted. */
export type Answer = "yes" | "no" | "none";

/**
 * The dialog takes over the keyboard while the human may be typing. Keys that come in this soon after
 * the dialog, or after another such key, were meant for the input and decide nothing.
 */
const TYPING_MS = 500;
/** Rows of the screen left to the rest of pi's frame. An estimate: other extensions may take more. */
const OTHER_ROWS = 8;
/** pi cuts a dialog that is too tall at the bottom, without a sign. Without this line, there is more. */
const END = "── end of the request ──";

/** The dialog before this one. pi would put a second dialog over an open one. */
let last: Promise<unknown> = Promise.resolve();

export function askHuman(ctx: ExtensionContext, request: Request, signal?: AbortSignal): Promise<Answer> {
	const interrupted = new Promise<Answer>((resolve) => signal?.addEventListener("abort", () => resolve("none"), { once: true }));
	const answer = last.then(() => Promise.race([ask(ctx, request, signal), interrupted]));
	last = answer.catch(() => {});
	return answer;
}

async function ask(ctx: ExtensionContext, request: Request, signal?: AbortSignal): Promise<Answer> {
	if (!ctx.hasUI || signal?.aborted) return "none";
	const facts = request.facts.flatMap(([label, text]) => `${label}: ${visible(text)}`.split("\n"));
	const title = visible(request.title);
	if (ctx.mode !== "tui") {
		const yes = await ctx.ui.confirm(title, facts.join("\n"), signal ? { signal } : undefined);
		return yes ? "yes" : signal?.aborted ? "none" : "no";
	}

	const answer = await ctx.ui.custom<Answer>((tui, theme, _keybindings, done) => {
		let top = 0;
		/** The furthest `top` at the last drawing. */
		let end = 0;
		let page = 1;
		let quietSince = Date.now();
		signal?.addEventListener("abort", () => done("none"), { once: true });

		const draw = (width: number): string[] => {
			const wrap = (text: string) => wrapTextWithAnsi(text, Math.max(1, width));
			const head = wrap(theme.style(title, { fg: "warning", bold: true }));
			const keys = withBadge(wrap(theme.style("y approve · n deny · ↑↓ scroll", { fg: "muted" })), width);
			const body = [...facts.flatMap(wrap), ...wrap(theme.style(END, { fg: "muted" }))];
			page = Math.max(1, (tui.terminal?.rows ?? 40) - OTHER_ROWS - head.length - keys.length);
			// Further than needed, so that rows pi has cut off can be brought up as well.
			end = Math.max(0, body.length - Math.ceil(page / 2));
			top = Math.min(top, end);
			const below = body.length - top - page;
			const more = below > 0 ? wrap(theme.style(`${below} MORE LINES BELOW`, { fg: "warning", bold: true })) : [];
			return [...head, ...keys, ...more, ...body.slice(top, top + page)];
		};
		const scroll = (rows: number) => {
			top = Math.max(0, Math.min(end, top + rows));
			tui.requestRender();
		};
		return {
			render: draw,
			invalidate: () => {},
			handleInput: (data) => {
				if (matchesKey(data, "escape")) return done("no");
				if (matchesKey(data, "down")) return scroll(1);
				if (matchesKey(data, "up")) return scroll(-1);
				if (matchesKey(data, "pageDown")) return scroll(Math.ceil(page / 2));
				if (matchesKey(data, "pageUp")) return scroll(-Math.ceil(page / 2));
				const now = Date.now();
				const typing = now - quietSince < TYPING_MS;
				if (typing) quietSince = now;
				else if (matchesKey(data, "y") || data === "Y") done("yes");
				else if (matchesKey(data, "n") || data === "N") done("no");
			},
		};
	});
	return answer ?? "none";
}

/** What the human reads is what runs: characters that hide or reorder text show as their code. */
export function visible(text: string): string {
	return text.replace(HIDDEN, (character) => `\\u{${character.codePointAt(0)!.toString(16)}}`);
}

/** Control characters except the line break, zero-width characters and direction marks. */
const HIDDEN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
