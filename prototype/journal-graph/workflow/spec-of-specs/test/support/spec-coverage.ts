/** `npm run spec-coverage`, see `src/coverage.ts`. */

import { runCoverage } from "../../src/coverage.ts";
import { PROJECT } from "./specs.ts";

await runCoverage(PROJECT, process.argv.slice(2));
