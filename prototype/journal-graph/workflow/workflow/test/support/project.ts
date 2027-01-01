/** A project folder, a pi agent folder and a folder for the stored iterations on disk, for one test. */

import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type ScopePaths, scopePaths } from "../../src/artifacts/paths.ts";
import type { Scope } from "../../src/workflow/scopes.ts";

export const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export class Project {
	readonly base: string;
	readonly dir: string;
	readonly agentDir: string;
	readonly storeDir: string;

	constructor() {
		this.base = realpathSync(mkdtempSync(join(tmpdir(), "pi-workflow-")));
		this.dir = join(this.base, "project");
		this.agentDir = join(this.base, "agent");
		this.storeDir = join(this.base, "stored");
		for (const folder of ["specs", "src", "workflow/workflow/specs", "workflow/workflow/templates", "workflow/spec-of-specs/specs"]) {
			mkdirSync(join(this.dir, folder), { recursive: true });
		}
		mkdirSync(this.agentDir, { recursive: true });
		cpSync(join(PLUGIN_ROOT, "templates/PLAN.md"), join(this.dir, "workflow/workflow/templates/PLAN.md"));
		this.write("specs/feature.md", "# Feature\n");
		this.write("workflow/workflow/specs/harness.md", "# Harness\n");
		this.write("workflow/spec-of-specs/specs/spec.md", "# How to write a spec\n");
		this.write("src/code.ts", "export {};\n");
	}

	paths(scope: Scope = "project"): ScopePaths {
		return scopePaths(this.dir, this.storeDir, scope);
	}

	write(path: string, text: string): void {
		mkdirSync(dirname(join(this.dir, path)), { recursive: true });
		writeFileSync(join(this.dir, path), text);
	}

	read(path: string): string {
		return readFileSync(join(this.dir, path), "utf8");
	}

	has(path: string): boolean {
		return existsSync(join(this.dir, path));
	}

	/** Every file of the project with its content, to prove that nothing changed. */
	snapshot(): Record<string, string> {
		const files: Record<string, string> = {};
		const visit = (folder: string) => {
			for (const entry of readdirSync(folder, { withFileTypes: true })) {
				const path = join(folder, entry.name);
				if (entry.isDirectory()) visit(path);
				else files[path.slice(this.base.length + 1)] = readFileSync(path, "utf8");
			}
		};
		visit(this.dir);
		if (existsSync(this.storeDir)) visit(this.storeDir);
		return files;
	}

	remove(): void {
		rmSync(this.base, { recursive: true, force: true });
	}
}
