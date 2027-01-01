/**
 * SPEC: pi-plugin.md, Pi UX. Draws the badge on the editor's bottom border, and on a dialog that takes the
 * editor's place.
 *
 * The badge is drawn into the border of the editor pi already has. It does not bring an editor of its
 * own: that would drop pi's input history and any other extension's editor. See `GOTCHAS.md`.
 */

import { CustomEditor, type ExtensionContext, ExtensionSelectorComponent } from "@earendil-works/pi-coding-agent";
import { type Editor, parseColor, sliceByColumn, visibleWidth } from "@earendil-works/pi-tui";
import type { Badge } from "../harness/badge.ts";

/** The border with the label flush at its right end. Too narrow a border stays as it is. */
export function withLabel(border: string, label: string, width: number): string {
	const room = width - visibleWidth(label) - 1;
	return room < 2 ? border : `${sliceByColumn(border, 0, room)} ${label}`;
}

/** What this pi process draws. It outlives the plugin, which `/reload` loads anew. */
export interface BadgeSlot {
	/** Draws the editor's bottom border. */
	draw: ((border: string, width: number) => string) | null;
	/** The badge as styled text, for a dialog. */
	label: (() => string) | null;
	/** The editor that was drawn last. */
	editor: Editor | null;
}

export const BADGE_SLOT = Symbol.for("pi-workflow.badge");
const INSTALLED = Symbol.for("pi-workflow.badge-installed");

type Border = (this: Editor, width: number, hiddenLineCount: number) => string;
type Registry = { [BADGE_SLOT]?: BadgeSlot };

function slot(): BadgeSlot {
	return ((globalThis as Registry)[BADGE_SLOT] ??= { draw: null, label: null, editor: null });
}

/** Lets every editor and every list dialog of pi ask the slot for its bottom border. Once per process. */
export function installBadge(): void {
	installOnEditors();
	installOnLists();
}

function installOnEditors(): void {
	const editors = CustomEditor.prototype as unknown as { renderBottomBorder: Border; [INSTALLED]?: true };
	if (editors[INSTALLED]) return;
	const original = editors.renderBottomBorder;
	editors.renderBottomBorder = function (width, hiddenLineCount) {
		const border = original.call(this, width, hiddenLineCount);
		slot().editor = this;
		return slot().draw?.(border, width) ?? border;
	};
	editors[INSTALLED] = true;
}

function installOnLists(): void {
	const lists = ExtensionSelectorComponent.prototype as unknown as { render(width: number): string[]; [INSTALLED]?: true };
	if (lists[INSTALLED]) return;
	const original = lists.render;
	lists.render = function (width) {
		const lines = original.call(this, width);
		const label = slot().label?.();
		return label && lines.length > 0 ? [...lines.slice(0, -1), withLabel(lines.at(-1)!, label, width)] : lines;
	};
	lists[INSTALLED] = true;
}

/** The lines of a dialog without a border, with the badge at the right end: beside the last line, or below it where that is too narrow. */
export function withBadge(lines: readonly string[], width: number): string[] {
	const label = slot().label?.() ?? "";
	const room = width - visibleWidth(label);
	if (label === "" || room < 0) return [...lines];
	const last = lines.at(-1) ?? "";
	const gap = room - visibleWidth(last);
	return gap < 2 ? [...lines, `${" ".repeat(room)}${label}`] : [...lines.slice(0, -1), `${last}${" ".repeat(gap)}${label}`];
}

/** Only the terminal UI has an editor. */
export function showBadge(ctx: ExtensionContext, source: () => Badge, editorDrawn: () => void): void {
	if (ctx.mode !== "tui") return;
	const { theme } = ctx.ui;
	const label = () => {
		const { text, colour } = source();
		return theme.style(text, { fg: parseColor(colour), bold: true });
	};
	slot().label = label;
	slot().draw = (border, width) => {
		editorDrawn();
		return withLabel(border, label(), width);
	};
	redrawBadge();
}

export function hideBadge(): void {
	slot().draw = null;
	slot().label = null;
	redrawBadge();
}

/** Whether the keyboard is with the editor, so with no dialog. */
export function editorHasKeyboard(): boolean {
	return slot().editor?.focused === true;
}

/** What Enter submits: with pi's list of commands open, the command chosen there instead of the text. */
export function completed(text: string): string {
	if (!/^\/\S*$/.test(text)) return text;
	const { autocompleteList } = slot().editor as unknown as { autocompleteList?: { getSelectedItem(): { value: string } | null } };
	const chosen = autocompleteList?.getSelectedItem();
	return chosen ? `/${chosen.value}` : text;
}

export function redrawBadge(): void {
	(slot().editor as unknown as { tui: { requestRender(): void } } | null)?.tui.requestRender();
}

/** Text the key has sent belongs into the input history like text sent with Enter. */
export function rememberInput(text: string): void {
	slot().editor?.addToHistory(text);
}
