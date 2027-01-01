/** This spec set itself, for its own tests and its own coverage. */

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Project } from "../../src/coverage.ts";
import { specSet } from "../../src/spec-reader.ts";
import { quotesFrom } from "../../src/spec-test.ts";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const SPECS_DIR = join(ROOT, "specs");
export const SPECS = specSet(SPECS_DIR);
export const { covers, prompts } = quotesFrom<"spec-review.md">(SPECS);

export const PROJECT: Project = {
	root: ROOT,
	specs: SPECS,
	/** `spec.md` holds requirements on specs, and a spec review covers those. */
	files: ["spec-review.md"],
	sources: "src/**/*.ts",
	tests: "test/**/*.test.ts",
	exceptions: {},
};
