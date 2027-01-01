/**
 * SPEC: harness.md, A focused model context. The text that takes the place of the conversation when the
 * harness resets the model context.
 */

import { readFileSync } from "node:fs";
import { relative } from "node:path";
import type { ScopePaths } from "../artifacts/paths.ts";
import { readSpecs, specChanges, storedSpecs } from "../artifacts/spec-changes.ts";
import type { OpenIteration } from "../artifacts/stored-iteration.ts";

/** Throws when the plan or the specs cannot be read: the reset then does not happen. */
export function resetText(paths: ScopePaths, open: OpenIteration | null): string {
	const plan = readFileSync(paths.plan, "utf8").trim();
	return [
		"The harness has removed the conversation so far. The plan and the changes to the specs take its place.",
		`<plan file="${paths.plan}">\n${plan}\n</plan>`,
		changes(paths, open),
	].join("\n\n");
}

function changes(paths: ScopePaths, open: OpenIteration | null): string {
	const folders = paths.specs.join(" and ");
	if (!open?.specs) return `The harness holds no copy of the specs from the start of this iteration. Read the specs the plan names in ${folders}.`;
	const diff = specChanges(storedSpecs(open.specs, paths), readSpecs(paths));
	if (diff === "") return `The specs in ${folders} have not changed since the iteration started.`;
	return `<spec-changes folder="${paths.root}" spec-sets="${paths.specs.map((folder) => `${relative(paths.root, folder)}/`).join(", ")}" since="the start of the iteration">\n${diff}\n</spec-changes>`;
}
