# Provider cache — open investigation

**Status (2026-11-27):** waiting on a few real sessions. No change to the state machine,
nothing decided. `npm run check` green (171 tests).

**Question** — does the workflow plugin cost more DeepSeek cache misses than necessary, and
what is the smallest change that fixes it?

## What is measured, not assumed

Method: for every assistant entry in a session file, compare its `usage.cacheRead` with the
previous request's prompt (`input + cacheRead`). A drop below 80% means the request prefix was
re-billed at the miss price; the difference is the re-read.

Over the 9 sessions in `~/.pi/agent/sessions/--…-journal-graph--/` (873 request pairs,
115.0 M prompt tokens):

- **97.00 %** of prompt tokens were cached; 23 requests lost the prefix, 21 of them right after
  a state transition.
- **3.12 M tokens** were re-billed; **1.45 M** of that in requests whose only transcript change
  was plugin-managed tools.
- At pi's prices for `deepseek-flash` ($0.30/M miss vs $0.006/M hit) that is **≈$0.43 of $3.03,
  ~14 %** of the bill.
- The other ~1.67 M comes with `deep_search_exa` / `web_search_advanced_exa` appearing or
  disappearing, almost always at a transition too — not the plugin's (open question 1).

## Why — verified in pi-ai, not from docs

- DeepSeek accepts no system messages mid-conversation (`supportsMidConvoSystemMessages` is unset
  in the model catalog and `~/.pi/agent/models.json` does not override it), so pi folds every
  section and tool patch into the **leading** system message before each request
  (`collapseSystemMessages` in `pi-ai/utils/transcript.js`).
- Reproduced locally with pi-ai's own `convertMessages`: a workflow-section-only change and a
  tool-only change each rewrite `messages[0]`; an unchanged transcript does not.
- So **every state transition rewrites the first tokens** and the whole conversation is re-read.
  Tools are not the special ingredient — the state section alone does it.
- Therefore "make the active tool set constant" gains **≈0 on DeepSeek**. Do not implement it on
  its own; it only pays off on models that take mid-conversation system messages.

## What is in the repo for this

- `src/extension.ts` — `traceRequest()` appends one line per model request to
  `<agent-dir>/workflow/<project-slug>.requests.jsonl`:
  `at, state, scope, repair, patched, messages, section (sha1[:12]), sectionLength, tools`.
  Written from `context_with_system`; it never reaches the model and is never read back.
- `tools/cache-report.mjs <session-dir>` — per miss: state, `patched`, prompt / cacheRead /
  re-read, `cause=plugin tools|other`, plus totals. Read-only.
- `specs/workflow.md` → Running the plugin — both are documented.
- `test/extension.test.ts` — "every model request is traced next to the iteration record".

## The evaluation (what to do next session)

1. Run a few normal iterations, including one with long conversations.
2. `node workflow/tools/cache-report.mjs ~/.pi/agent/sessions/--Users-heartlabs-dev-prompt-yourself-prototype-journal-graph--/`
3. Check: is every miss at a transition (`patched=true`, state changed)? Is `cause=plugin tools`
   vs `other` split as above? The decisive case to look for is a miss where **only the workflow
   section changed and the tools are identical** — that is the direct proof of the folding
   above, and it should exist because the section changes at every transition.
4. Compare the total cached % against the **97.00 %** baseline.

## Decision pending

- **A. Leave it.** On this provider the cost is structural: one conversation re-read per
  transition, i.e. ~3–4 per iteration.
- **B. Keep the head constant for the whole session** — no section changes and no tool changes —
  and deliver the state prompt as a transcript message at the tail (the mechanism the handover
  `custom_message` already uses). A transition then costs only the new text. Needs: a README
  change (the state stops being a prompt section), a check of what compaction does at the
  boundary (the state must be re-injected there), and an A/B on the same measurement.
- **C. Something smaller** — nothing identified yet.

## Open questions

1. Do the exa/MCP tools appear and disappear because of `syncTools`? The code says no — it starts
   from `getActiveTools() ∪ getAllTools()` and only manages `edit, write, bash, bash_approved,
   workflow_advance, workflow_state` — yet the flapping always co-occurs with a transition.
   1.67 M tokens, larger than everything the plugin costs.
2. Would option B's tail message be read as a takeover? The chat rules key off `input` events,
   not transcript messages, so it should not be — untested.

## Not verified

- No live session has written a trace yet (the plugin needs `/reload`); `cache-report.mjs` has
  only been run against sessions that predate the trace.
- DeepSeek's own serialization is inferred from the converter and the session data, not from
  their documentation.
