/**
 * Silence pi's "Could not read <file>" warnings for context files *outside* this
 * project.
 *
 * Why this exists: pi scans ancestor directories for AGENTS.md/CLAUDE.md. On macOS
 * the parent folder here is not readable by the sandboxed process, so pi logs a
 * warning with `console.error` while the TUI is already running — which corrupts the
 * screen and hides the footer. There is no setting or event to turn that off.
 *
 * The suppression is deliberately narrow:
 * - only messages starting with "Warning: Could not read ",
 * - only file paths outside the current project,
 * - everything else (including this repo's own unreadable files) still prints.
 */

const ANSI = /\u001b\[[0-9;]*m/g;
const PREFIX = "Warning: Could not read ";

export function isForeignContextWarning(line: string, cwd: string): boolean {
	const plain = line.replace(ANSI, "");
	if (!plain.startsWith(PREFIX)) return false;

	const rest = plain.slice(PREFIX.length);
	const path = rest.split(": ")[0] ?? "";
	// Only absolute paths are context-file warnings; anything else is left alone.
	if (!path.startsWith("/")) return false;

	const root = cwd.endsWith("/") ? cwd : `${cwd}/`;
	return !(path === cwd || path.startsWith(root));
}

/** Install the filter once per process. Idempotent. */
export function silenceForeignContextWarnings(cwd: string): void {
	const applied = Symbol.for("pi-workflow.quiet-context-warnings");
	const consoleWithFlag = console as Console & { [applied]?: boolean };
	if (consoleWithFlag[applied]) return;
	consoleWithFlag[applied] = true;

	const original = console.error.bind(console);
	console.error = (...args: unknown[]) => {
		const first = args[0];
		if (typeof first === "string" && isForeignContextWarning(first, cwd)) return;
		original(...args);
	};
}
