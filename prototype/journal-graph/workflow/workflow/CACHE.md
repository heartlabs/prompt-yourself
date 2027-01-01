# Provider cache — open investigation

**Status (2026-12-30):** the existing request traces have been evaluated, and the direction below is
built (iteration 26). Its effect on cost and quality is not measured yet. The plugin still does not
write the request trace (removed with iteration 17).

**Question** — does the workflow plugin cost more DeepSeek cache misses than necessary, and
what is the smallest change that fixes it?

## Earlier baseline (before the traces)

Method: for every assistant entry in a session file, compare its `usage.cacheRead` with the
previous request's prompt (`input + cacheRead`). A drop below 80% means the request prefix was
re-billed at the miss price; the difference is the re-read.

Over the 9 sessions in `~/.pi/agent/sessions/--…-journal-graph--/` measured before the trace
existed (873 request pairs, 115.0 M prompt tokens):

- **97.00 %** of prompt tokens were cached; 23 requests lost the prefix, 21 of them right after
  a state transition.
- **3.12 M tokens** were re-billed; **1.45 M** of that in requests whose only transcript change
  was plugin-managed tools.
- At pi's prices for `deepseek-flash` ($0.30/M miss vs $0.006/M hit) that is **≈$0.43 of $3.03,
  ~14 %** of the bill.
- The other ~1.67 M comes with `deep_search_exa` / `web_search_advanced_exa` appearing or
  disappearing, almost always at a transition too — not the plugin's (open question 1).

## Evaluation of the traces (2026-12-30)

Data evaluated:

- Trace file `<agent-dir>/workflow/--Users-heartlabs-dev-prompt-yourself-prototype-journal-graph--.requests.jsonl`:
  2,746 lines, from 2026-11-27T18:29:58Z to 2026-12-21T10:46:42Z. No trace lines exist after that.
- 17 of the 38 session files contain requests covered by the trace (the trace starts partway
  through the 2026-11-27T17:15 session; sessions before that and the 2026-12-30 sessions have no
  trace lines): **2,707 traced requests, 333.89 M prompt tokens, 312.38 M cacheRead = 93.56 %
  cached**, against the 97.00 % baseline.
- `cache-report.mjs` prints the whole trace's line count for each session and attaches the last
  trace line to sessions after the trace ends; the totals and miss classifications below were
  recomputed by pairing only requests that have a trace line inside that session's time window.

Misses in the traced pairs: **174** requests lost the prefix (173 pairs with both requests traced,
plus 1 at the start of the trace whose previous request was not traced). Re-read total:
**21.38 M tokens** (21.28 M in the 173 traced pairs + 0.10 M at the trace start), i.e. ~6.4 % of
the traced prompt tokens vs 2.7 % in the baseline.

Breakdown of the 173 traced-pair misses (21.28 M re-read):

| what changed between the two requests | misses | re-read tokens | share |
|---|---:|---:|---:|
| tools changed, plugin-managed tools only | 72 | 7,759,898 | 36.5 % |
| tools changed, read-only `grep`/`find`/`ls` (+ managed) | 47 | 6,665,226 | 31.3 % |
| tools identical, workflow section changed (section-only) | 30 | 4,823,407 | 22.7 % |
| tools changed, exa/MCP-related (alone or with managed/read-only) | 10 | 667,653 | 3.1 % |
| tools identical, section identical (compaction / startup / cache expiry) | 14 | 1,363,619 | 6.4 % |

- **Transitions:** 145 of the 173 misses have a state change between the two requests; 156 have a
  changed workflow-section hash. All 2,746 trace lines have `patched=true`, so `patched` does not
  distinguish transitions. 222 traced pairs have a state change: 145 miss, 77 do not; those 77
  have an unchanged section hash and were not investigated further.
- **Decisive case confirmed:** 30 misses had the workflow section changed and the tool list
  identical (4.82 M re-read; 23 also had a state change, 7 had the same state with a changed
  section). This is the direct proof that the section alone, with no tool change, re-bills the
  whole conversation.
- **Tool list alone also suffices:** 3 misses changed the tools with an unchanged section (2
  plugin-managed-only, 0.41 M; 1 other, 0.04 M).
- **Non-transition misses:** among the 14 with neither section nor tool change, 7 are sharp
  prompt drops to 14–21 % of the previous prompt (compaction/context truncation), 4 are tiny
  startup requests (prompt < 1.1 k, `cacheRead=0`), and 3 are `cacheRead=0` at ~24 k prompt in
  one 2026-12-08 session (cause not established). For the 7 prompt drops the re-read figure
  above overstates cost: the dropped prefix is no longer sent, not re-billed; only the smaller
  new prompt is uncached.

## Why — verified in pi-ai, not from docs

- DeepSeek accepts no system messages mid-conversation (`supportsMidConvoSystemMessages` is unset
  in the model catalog and `~/.pi/agent/models.json` does not override it), so pi folds every
  section and tool patch into the **leading** system message before each request
  (`collapseSystemMessages` in `pi-ai/utils/transcript.js`).
- Reproduced locally with pi-ai's own `convertMessages`: a workflow-section-only change and a
  tool-only change each rewrite `messages[0]`; an unchanged transcript does not.
- The 30 section-only and 3 tool-only misses in the traces match this directly.
- Therefore "make the active tool set constant" gains **≈0 on DeepSeek** if the section still
  changes. Conversely, with a constant leading message (static system prompt, constant tool
  list, state at the tail), state transitions append only new tail text and the head prefix stays
  cached.

## What is in the repo for this

- `<agent-dir>/workflow/<project-slug>.requests.jsonl` — the existing traces, one line per model
  request: `at, state, scope, repair, patched, messages, section (sha1[:12]), sectionLength, tools`.
  Nothing writes them any more. The state names in them are those of the old plugin (`IDLE`, `S8`).
- `tools/cache-report.mjs <session-dir>` — per miss: state, `patched`, prompt / cacheRead /
  re-read, `cause=plugin tools|other`, plus totals. Read-only. For a session without a trace it
  takes the state from the session file.

## Direction (agreed 2026-12-30, built with iteration 26)

Keep the leading message constant and reset the conversation before the build phase. The rules are in
`specs/harness.md`, "A focused model context"; this is how they are built.

1. **Constant head.** One static system prompt and one constant tool list for all states, in both
   harnesses. Disabled tools stay visible and their calls are refused. The state section is a message
   in the conversation, sent again after each change and after a compaction.
2. **A deterministic reset at every `S3 → S4`**, also after `agent: plan wrong`. The full `PLAN.md` and
   the diff of the scope's spec sets since the iteration started take the place of the conversation. No
   LLM summarization. The stored open iteration holds the copy of the specs the diff starts from.
   - pi: `context_edit` entries at `turn_end`, inside the run.
   - Claude Code: the turn ends, `/compact` runs with our text as its answer, a new turn starts.
3. **No other automatic compaction by the workflow.** Not at `S4`/`S4Q → S6` (the test needs the build
   context), at `S7 → S1` or on `/proceed n` (the human can start a new session for a fresh
   transcript), or inside the `S6 → S5 → S4Q → S6` quick loop (test findings are the whole point).

`tools/cache-report.mjs` counts each reset as a miss, although the dropped tokens are not sent again.

Why this direction:

- The traces show 156 of 173 misses coincide with a workflow-section change and 129 with a tool
  change. A constant head removes those; only non-transition misses (compaction/expiry/startup)
  and the deliberate reset remain.
- `S4` is the largest state in the trace: 885 of 2,746 trace lines (32.2 %), so resetting before
  `S4` shrinks the state with the most requests. The trace predates `S4Q`, so there is no `S4Q`
  share.
- Corrected premise: the claim that `S3 → S4` already pays a miss applies only to the current
  per-state head. With a constant head, a state change does not rewrite `messages[0]`. The reset
  still keeps the static head (system prompt + tools) identical from token 0, so that prefix can
  hit the cache; the old conversation simply stops being sent (dropped tokens are not billed as
  misses), and only the new `PLAN.md`-seeded context is uncached once.
- 7 of the 14 no-change misses are prompt drops to 14–21 % of the previous prompt; their re-read
  figure is an upper bound (see above).

Open costs and risks:

- `PLAN.md` must carry enough context after the reset; how many tokens the reset saves and
  whether losing the `S1`–`S3` discussion hurts quality are unmeasured (no A/B yet).

## Open questions

1. Did the exa/MCP tools appear and disappear because of the old plugin's `syncTools`? It started
   from `getActiveTools() ∪ getAllTools()`, so it could bring back a tool another extension had
   switched off, and the flapping always co-occurred with a transition.
   - In the traced misses, `deep_search_exa`/`web_search_advanced_exa` (or the other exa tools)
     changed in 10 misses, 0.67 M re-read (3.1 %) — much less than the ~1.67 M baseline; read-only
     `grep`/`find`/`ls` toggling (+ managed tools) is 47 misses, 6.67 M (31.3 %).
   - In the four 2026-12-30 sessions (no trace): no `toolsAdded`/`toolsRemoved` event adds or
     removes `deep_search_exa` or `web_search_advanced_exa`; they appear only in the stored
     configured tool lists. Two of the sessions contain state transitions and the new state names
     (`S4Q`, `S7`). This shows no recurrence in that short window, but with no trace and few
     sessions it does not prove the old cause.

## Not verified

- DeepSeek's own serialization is inferred from the converter and the session data, not from
  their documentation.
- Sessions after 2026-12-21 have no trace; the exa/tool checks for 2026-12-30 rely on session
  transcript events, not per-request trace lines.
- The cause of the 3 `cacheRead=0` misses at ~24 k prompt in the 2026-12-08 session is not
  established; the 77 state-change pairs with an unchanged section and no miss were not
  investigated.
- Token savings, cache recovery and quality after the `PLAN.md`-seeded reset at `S3 → S4` are
  unmeasured; no A/B has been run.
