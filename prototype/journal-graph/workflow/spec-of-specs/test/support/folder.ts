/** A temporary folder with a few files, for one test. */

import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export function inFolder<Result>(files: Readonly<Record<string, string>>, run: (folder: string) => Result): Result {
	const folder = realpathSync(mkdtempSync(join(tmpdir(), "spec-of-specs-")));
	try {
		for (const [name, text] of Object.entries(files)) {
			mkdirSync(dirname(join(folder, name)), { recursive: true });
			writeFileSync(join(folder, name), text);
		}
		return run(folder);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}
