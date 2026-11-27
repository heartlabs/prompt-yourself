/**
 * The state badge, rendered on the editor's bottom border.
 *
 * Why here: `ctx.ui.setStatus()` always renders on a separate footer line, and the
 * footer is shared with other plugins, so it must not be replaced. The editor's
 * bottom border is an existing line directly below the input — a badge there costs
 * no extra line and touches nothing else.
 *
 * SPEC: ../../README.md → Pi UX
 */

import { CustomEditor, type KeybindingsManager } from "@earendil-works/pi-coding-agent";
import type { EditorTheme, TUI } from "@earendil-works/pi-tui";
import { sliceByColumn, visibleWidth } from "@earendil-works/pi-tui";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { LabelColor } from "./machine.ts";

/**
 * Put `label` flush right on a full-width border line, separated by one column.
 * Pure string math so it can be tested without a terminal.
 */
export function fitLabelRight(line: string, label: string, width: number): string {
	if (width <= 0) return line;
	const labelWidth = visibleWidth(label);
	// Too narrow to show the badge without eating the border: leave the line alone.
	if (labelWidth === 0 || labelWidth + 3 > width) return line;
	const keep = width - labelWidth - 1;
	const head = sliceByColumn(line, 0, keep);
	return `${head} ${label}`;
}

export interface BadgeSource {
	/** Current badge text, e.g. "S3 (PLAN)", "S8 (REPAIR)". */
	text(): string;
	/** Foreground token for the badge. */
	color(): LabelColor;
	/** False while the workflow is disabled: the badge disappears entirely. */
	visible(): boolean;
}

function badge(theme: Theme, source: BadgeSource): string {
	if (!source.visible()) return "";
	return theme.style(` ${source.text()} `, { fg: source.color(), bold: true });
}

export class WorkflowEditor extends CustomEditor {
	private readonly fullTheme: Theme;
	private readonly source: BadgeSource;

	constructor(
		tui: TUI,
		theme: EditorTheme,
		keybindings: KeybindingsManager,
		fullTheme: Theme,
		source: BadgeSource,
	) {
		// Mirror pi's default editor: the working spinner is embedded in the top
		// border. Without this, pi renders a separate status row above the editor,
		// which shifts the footer down a line and leaves a stale ghost line.
		super(tui, theme, keybindings, { embedWorkingStatus: true });
		this.fullTheme = fullTheme;
		this.source = source;
	}

	override renderBottomBorder(width: number, hiddenLineCount: number): string {
		const line = super.renderBottomBorder(width, hiddenLineCount);
		const label = badge(this.fullTheme, this.source);
		if (!label) return line;
		return fitLabelRight(line, label, width);
	}
}
