/** How a test of the workflow names the requirements it covers, see `spec-of-specs/src/spec-test.ts`. */

import { quotesFrom } from "../../../spec-of-specs/src/spec-test.ts";
import { type SpecFile, WORKFLOW_SPECS } from "../../tools/spec-reader.ts";

export { plainTest, type Quote, specTest } from "../../../spec-of-specs/src/spec-test.ts";
export const { covers, prompts } = quotesFrom<SpecFile>(WORKFLOW_SPECS);
