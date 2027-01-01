/** The workflow's own spec set and the spec of specs, for the generator and for the tests. */

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { specSet } from "../../spec-of-specs/src/spec-reader.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

export const SPECS_DIR = join(HERE, "..", "specs");
export const WORKFLOW_SPECS = specSet(SPECS_DIR);
export const SPEC_OF_SPECS_DIR = join(HERE, "..", "..", "spec-of-specs", "specs");
export const SPEC_OF_SPECS = specSet(SPEC_OF_SPECS_DIR);

export const REQUIREMENT_FILES = [
	"workflow.md",
	"harness.md",
	"interface.md",
	"pi-plugin.md",
	"claude-plugin.md",
	"artifacts.md",
	"spike-iterations.md",
] as const;
export type SpecFile = (typeof REQUIREMENT_FILES)[number];
