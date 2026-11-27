import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { WorkflowEditor, fitLabelRight } from "../src/editor.ts";

const BORDER = "─".repeat(80);

describe("badge placement on the editor border", () => {
	test("flush right, one column of gap, full width preserved", () => {
		const out = fitLabelRight(BORDER, " S3 ", 80);
		assert.equal([...out].length, 80);
		assert.ok(out.endsWith(" S3 "), out.slice(-8));
		assert.ok(out.startsWith("─"), "keeps the border on the left");
	});

	test("never wider than the terminal", () => {
		for (const width of [10, 20, 40, 120]) {
			const out = fitLabelRight("─".repeat(width), " S6 ", width);
			assert.equal([...out].length, width, `width ${width}`);
		}
	});

	test("leaves the border untouched when there is no room", () => {
		assert.equal(fitLabelRight("───", " S3 ", 3), "───");
		assert.equal(fitLabelRight("", " S3 ", 0), "");
	});

	test("keeps pi's embedded working status (no extra row above the editor)", () => {
		// Regression: without embedWorkingStatus, pi moves its spinner into a
		// separate status row, the footer is pushed down and the cwd line is clipped.
		const fake = Object.create(WorkflowEditor.prototype) as any;
		assert.equal(fake.embedWorkingStatus, undefined, "field only set by the constructor");
		const editor = new WorkflowEditor(
			{ requestRender() {}, setFocus() {} } as any,
			{ borderColor: (text: string) => text } as any,
			{} as any,
			{ style: (text: string) => text, fg: (text: string) => text } as any,
			{ text: () => "S1", color: () => "accent", visible: () => true },
		);
		assert.equal((editor as any).embedWorkingStatus, true);
	});

	test("an empty badge is a no-op", () => {
		assert.equal(fitLabelRight(BORDER, "", 80), BORDER);
	});
});
