/**
 * Keeps one of pi's warnings off the screen: "Could not read <file>" for context files outside the
 * project. macOS denies pi the folders above this one, pi reports that with `console.error` while the
 * terminal UI runs, and the line destroys the footer. pi has no setting for it. See `GOTCHAS.md`.
 *
 * While the workflow is off, pi behaves as without the plugin, so the filter passes everything on.
 */

const ANSI = /\u001b\[[0-9;]*m/g;
const PREFIX = "Warning: Could not read ";
const INSTALLED = Symbol.for("pi-workflow.console-filter");

export function isForeignContextWarning(line: string, cwd: string): boolean {
	const plain = line.replace(ANSI, "");
	if (!plain.startsWith(PREFIX)) return false;
	const path = plain.slice(PREFIX.length).split(": ")[0] ?? "";
	return path.startsWith("/") && path !== cwd && !path.startsWith(cwd.endsWith("/") ? cwd : `${cwd}/`);
}

interface Filter {
	/** Warnings kept back before it was known whether the workflow governs this session. */
	early: unknown[][] | null;
	passesAll: () => boolean;
	print: (...args: unknown[]) => void;
}

/** Installs the filter once per process. `passesAll` is asked on every line. */
export function installConsoleFilter(cwd: string, passesAll: () => boolean): void {
	const registry = globalThis as { [INSTALLED]?: Filter };
	if (registry[INSTALLED]) {
		registry[INSTALLED].passesAll = passesAll;
		return;
	}
	const filter: Filter = { early: [], passesAll, print: console.error.bind(console) };
	registry[INSTALLED] = filter;
	console.error = (...args: unknown[]) => {
		if (typeof args[0] === "string" && isForeignContextWarning(args[0], cwd) && !filter.passesAll()) {
			filter.early?.push(args);
			return;
		}
		filter.print(...args);
	};
}

/** Called once the session knows whether the workflow governs it. Prints what was kept back if not. */
export function settleConsoleFilter(governed: boolean): void {
	const filter = (globalThis as { [INSTALLED]?: Filter })[INSTALLED];
	if (!filter) return;
	if (!governed) for (const args of filter.early ?? []) filter.print(...args);
	filter.early = null;
}
