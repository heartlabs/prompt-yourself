# Plan — iteration 6

> completed 2026-11-30

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

## Steps

### 1. `src/machine.ts` — the three rules in the gated shell line

In `statePrompt` (currently lines 757–762) the `- Shell:` line stays as it is; for
every state whose `policy(state).shell` is not `"free"` it is followed by three
bullets, in this order and wording (prompt voice, one statement each, no per-state
copies):

- `- Asking is a last resort: never for information that read, grep, find or ls can produce. It is for what is not on disk — an npm run, a curl request, a process list.`
- `- Ask at the end: everything that does not depend on the output comes first, so approving it produces the answer instead of starting the work. Carry on after the output arrives.`
- `- A command whose work belongs to a later state is not asked for now: name it, say what it would be for, and stop. Record it in the plan (S3) together with the decisions its outcome would shape.`

States with `shell: "free"` (`S4`, `S8`) keep the single `- Shell: available.` line
and get none of the three.

### 2. `src/machine.ts` — S3 records the commands

In the `case "S3"` copy, add one guideline after the `workflow_advance({ state: "S1" })`
one: `"The plan may name the bash commands the work needs, and what each outcome would implicate."`
Nothing else in the S3 copy changes — the deferral rule itself is not restated.

### 3. `src/extension.ts` — the tool description repeats rules 1 and 2

In `gatedShellTool.description` (currently line 1437), insert the two rules directly
after the opening sentence `Propose a shell command for human approval.` and before
`State the exact command, …`, so the rules are read before the mechanics:

> `Use it only when read, grep, find or ls cannot produce the same information: it is for what is not on disk. Do the work that does not depend on the output first, then ask, so approving the command produces the answer rather than starting the work.`

`label`, `promptSnippet` and `parameters` are unchanged, so `purpose`/`why_safe`
keep their meaning and no new parameter is added.

### 4. `test/machine.test.ts` — the prompt carries the rules where the tool exists

New test in the `statePrompt` describe block:

- for each of `IDLE`, `S1`, `S2`, `S3`, `S5`, `S6`, `S7`: the prompt matches
  `/last resort/`, `/Ask at the end/` and `/later state/`;
- `S4` and `S8` match none of the three;
- in `S2` each of the three phrases occurs exactly once (no double statement);
- in `S3` the prompt still names `workflow_advance({ state: "S1" })` alongside the
  new plan guideline, i.e. the existing assertions at lines 364–371 keep passing.

### 5. `test/extension.test.ts` — the tool description carries them too

Expose the registered tools in the `harness` return value (one accessor:
`toolDescription: (name: string) => tools.get(name)?.description`), then add a test
asserting the `bash_approved` description matches `/read, grep, find or ls/` and
`/then ask/` — i.e. rules 1 and 2 only, not the deferral rule.

## Verification

1. `cd workflow && npm run check` — typecheck plus the whole test suite, including
   the new tests of steps 4 and 5. Must pass with no type errors.
2. `grep -c "last resort" src/machine.ts` → `1`, and
   `grep -n "later state" src/machine.ts` → one occurrence, inside `statePrompt`:
   the rules exist once in the source and are only spread per state by the function.
3. Read the rendered prompt by hand: `statePrompt` output for `S2` and `S4` in the
   test's fixture, confirming the gated states carry four shell bullets and the free
   ones one.

Not verifiable here: whether the agent actually reaches for `bash_approved` less
often — that is prompt behaviour, judged in the next `S1`. No A/B on
`sample-journal-25/` applies: nothing about compilation changes.
