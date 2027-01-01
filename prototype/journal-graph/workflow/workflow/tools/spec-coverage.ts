/** `npm run spec-coverage`, see `spec-of-specs/src/coverage.ts`. */

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runCoverage } from "../../spec-of-specs/src/coverage.ts";
import { REQUIREMENT_FILES, WORKFLOW_SPECS } from "./spec-reader.ts";

await runCoverage(
	{
		root: join(dirname(fileURLToPath(import.meta.url)), ".."),
		specs: WORKFLOW_SPECS,
		files: REQUIREMENT_FILES,
		sources: "src/**/*.{ts,tsx}",
		tests: "test/**/*.test.ts",
		exceptions: {
			"The differences:": "introduces a list, and the list items are covered one by one",
		},
	},
	process.argv.slice(2),
);
