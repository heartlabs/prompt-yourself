/**
 * Read-only report: which model requests lost the provider's prefix cache, and
 * whether the workflow plugin was the reason.
 *
 *   node workflow/workflow/tools/cache-report.mjs ~/.pi/agent/sessions/<slug>/
 *
 * Reads the session `.jsonl` (usage per request, plus the persisted prompt/tool
 * patches) and, when it exists, the `.requests.jsonl` trace that older versions of
 * the plugin wrote next to the iteration record. Nothing is written.
 *
 * A provider caches the request *prefix*. A request whose cacheRead is much
 * smaller than the previous request's prompt re-billed the conversation at the
 * miss price. The tool list is part of the prefix, so one tool change costs the
 * whole conversation — that is the number this report is about.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const MANAGED = ["edit", "write", "bash", "bash_approved", "workflow_advance", "workflow_state"];
/** Prompt sections a `sections` patch carries only because the tools changed. */
const INTERNAL = ["tools", "rules"];

const dir = process.argv[2];
if (!dir) {
	console.error("usage: cache-report.mjs <session-dir>");
	process.exit(1);
}

function readJsonl(file) {
	if (!existsSync(file)) return [];
	return readFileSync(file, "utf8")
		.split("\n")
		.filter(Boolean)
		.flatMap((line) => {
			try {
				return [JSON.parse(line)];
			} catch {
				return [];
			}
		});
}

/** The trace of an older version: `<agent-dir>/workflow/<slug>.requests.jsonl`, in pi's agent folder. */
function tracePathFor(sessionDir) {
	return join(dirname(dirname(sessionDir)), "workflow", `${basename(sessionDir)}.requests.jsonl`);
}

/**
 * One row per model request: the prompt and the cached part from its usage, and
 * the tool list as the transcript declared it. The trace, when present, adds the
 * state and whether the plugin patched that request.
 */
function requests(sessionFile, trace) {
	const rows = [];
	let tools = [];
	let state;
	let next = 0;
	for (const entry of readJsonl(sessionFile)) {
		if (entry.type === "custom" && entry.customType === "workflow-state") {
			state = entry.data?.state ?? state;
			continue;
		}
		if (entry.type === "custom" && entry.customType === "workflow-session") {
			state = entry.data?.places?.[entry.data.current]?.state ?? state;
			continue;
		}
		if (entry.type !== "message" || !entry.message) continue;
		const message = entry.message;
		if (message.role === "system") {
			for (const added of message.toolsAdded ?? []) if (!tools.includes(added.name)) tools.push(added.name);
			for (const removed of message.toolsRemoved ?? []) {
				tools = tools.filter((name) => name !== (removed.name ?? removed));
			}
			continue;
		}
		if (message.role !== "assistant" || !message.usage) continue;
		const prompt = message.usage.input + message.usage.cacheRead;
		if (prompt <= 0) continue;
		const at = Date.parse(entry.timestamp);
		// The trace line is written just before the request it describes.
		while (next < trace.length && trace[next].at <= at) next += 1;
		const traced = trace[next - 1];
		rows.push({
			state: traced?.state ?? state,
			patched: traced?.patched,
			prompt,
			cacheRead: message.usage.cacheRead,
			tools: [...tools],
		});
	}
	return rows;
}

function report(sessionFile, trace) {
	const rows = requests(sessionFile, trace);
	let lostManaged = 0;
	let lostOther = 0;
	for (let index = 1; index < rows.length; index += 1) {
		const previous = rows[index - 1];
		const current = rows[index];
		if (current.cacheRead >= previous.prompt * 0.8) continue;
		const lost = previous.prompt - current.cacheRead;
		const changed = [
			...previous.tools.filter((name) => !current.tools.includes(name)),
			...current.tools.filter((name) => !previous.tools.includes(name)).map((name) => `+${name}`),
		];
		const managed = changed.length > 0 && changed.every((name) => MANAGED.includes(name.replace("+", "")));
		if (managed) lostManaged += lost;
		else lostOther += lost;
		console.log(
			`#${index} ${current.state ?? "?"}${current.patched === undefined ? "" : ` patched=${current.patched}`} ` +
				`prompt=${current.prompt} cacheRead=${current.cacheRead} re-read=${lost} ` +
				`cause=${managed ? "plugin tools" : "other"} toolΔ=[${changed.join(",")}]`,
		);
	}

	const total = rows.reduce((sum, row) => sum + row.prompt, 0);
	const cached = rows.reduce((sum, row) => sum + row.cacheRead, 0);
	console.log(`${rows.length} requests, prompt=${total} cacheRead=${cached} (${((100 * cached) / total).toFixed(2)}%)`);
	console.log(`re-read by plugin tool changes: ${lostManaged}; by everything else: ${lostOther}`);
}

const sessions = readdirSync(dir)
	.filter((file) => file.endsWith(".jsonl") && !file.endsWith(".requests.jsonl"))
	.sort();
if (sessions.length === 0) console.log(`${dir}: no sessions`);
for (const session of sessions) {
	const trace = readJsonl(tracePathFor(dir));
	console.log(`\n=== ${session} (${trace.length} trace lines)`);
	report(join(dir, session), trace);
}
