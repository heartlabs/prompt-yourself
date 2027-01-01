# Workflow plugin

One workflow, two harnesses: a plugin for pi and a mod for Claude Code. They run side by side on the same
project and share the open iteration.

The specs are in [`specs/`](./specs/README.md); start at the table there. Where a
spec disagrees with the code, the spec wins and we stop.

The workflow scope, one folder up, holds two parts. They share its plan and its archive:

| folder | what |
|---|---|
| `workflow/` | this plugin: its specs, code, tests and plan template |
| `spec-of-specs/` | [how to write and review a spec](../spec-of-specs/README.md), with the tools both parts use |

Candidates for later: [`TODO.md`](./TODO.md). Host-side traps: [`GOTCHAS.md`](./GOTCHAS.md).
Provider-cache investigation: [`CACHE.md`](./CACHE.md).

## Where a spec change lands in the code

One folder per spec file. Nothing outside `src/pi` knows pi, and nothing outside `src/claude` knows
Claude Code; what the texts say about them is in their `Host` (`src/harness/host.ts`).

| spec | code |
|---|---|
| `workflow.md` states, transition table, scopes | `src/workflow/` |
| `artifacts.md`, `spike-iterations.md` cleanup, the actions on an iteration | `src/artifacts/` |
| `harness.md`, `interface.md` | `src/harness/` |
| `pi-plugin.md` | `src/pi/` |
| `claude-plugin.md` | `src/claude/` |
| the wording of a rule for the agent | nowhere by hand: `npm run sync-spec` copies it |

Three texts are written by hand, because no spec sentence says them in this form: the "to do" part of
a transition message (`src/harness/messages.ts`), the plan template (`templates/PLAN.md`) and the
frame of the state section (`src/harness/state-section.ts`). `test/spec/prompt.test.ts` lists the
spec sentences the first two rest on.

Where the specs leave room, the choices made are in `../archive/PLAN-17.md` (D1-D38). They are free to change.

Every event takes one path: a trigger in `src/pi` calls `Harness.fire(event)`, which checks the
event, runs the actions on disk, saves the session's state and returns an `Outcome`. `src/pi` turns
the outcome into messages, tools and badge. Nothing else changes a state. `/workflow disable` and
`/workflow enable` are no events: they go through `Harness.command()`.

## The mod for Claude Code

```sh
claude --plugin-dir workflow/workflow/src/claude/mod     # in the project folder; needs `node` on the PATH
```

A mod cannot bind `⌘P`, so you bind it yourself, once, in `~/.claude/keybindings.json`. `⌃⌥P` is for terminals that
do not send `⌘`:

```json
{
  "$schema": "https://www.schemastore.org/claude-code-keybindings.json",
  "$docs": "https://code.claude.com/docs/en/keybindings",
  "bindings": [
    { "context": "Chat", "bindings": { "cmd+p": "command:proceed", "ctrl+alt+p": "command:proceed" } }
  ]
}
```

A mod has no Node and may import nothing outside its own folder. So `src/claude/mod/` only connects
Claude Code's events, and asks a helper process, `src/claude/host.ts`, one question at a time: JSON on
stdin, JSON on stdout, about 0.1 s each. The helper builds the same `Harness` as pi and does everything on
disk. `mod/hooks/protocol.ts` holds the types of both sides.

| what | where |
|---|---|
| the stored open iterations | `~/.workflow`, shared with pi; `WORKFLOW_DIR` names another folder |
| the state of a Claude session, and the place of its latest event for the rewind rule | `sessions/<session id>.json` in the data folder Claude Code gives the mod |
| off, repair mode, running background work | the memory of the mod (`mod/hooks/live.ts`) |

When the helper cannot run, every guard refuses. `/workflow repair` and `/workflow disable` work without it.

## Changing something

Once: `npm install` here and in `../spec-of-specs`, whose tools the tests use.

1. `npm run sync-spec` after an edit of a spec: copies the rule texts the agent reads into
   `src/harness/spec-text.generated.ts`.
2. `npm run spec-coverage`: names each sentence that is new or whose words changed, and the tests and
   code constructs that quoted the old words. They show where the behaviour lives.
3. Change code and tests. `npm run check` runs types and tests:
   - every requirement needs coverage; [`spec.md`](../spec-of-specs/specs/spec.md) rule 22 says by what. The syntax
     is in `spec-test.ts` and `code-constructs.ts` of `../spec-of-specs/src/`,
   - a changed table or path fails `test/spec/conformance.test.ts`.
4. `npm run spec-coverage -- <words>` lists the tests and code constructs that cover the sentences
   with these words.
5. `npm run check-specs -- ../workflow/specs` in `../spec-of-specs` checks the rules of a spec that need no
   judgement. The skill there guides a spec review.

| tests | what runs |
|---|---|
| `test/spec/` | specs against tables, prompt text and coverage |
| `test/unit/` | harness, artifacts and the helper of the Claude mod, on a real folder without a host |
| `test/runtime/` | the plugin inside the real pi runtime, with a scripted model |
| `test/runtime/terminal.test.ts` | the same in pi's real interactive mode, on a simulated screen |
| `test/runtime/claude-mod.test.ts` | Claude Code's own test kit on the mod, with a scripted helper; needs `claude` on the `PATH`, asks no model |

The kit's tests are in `src/claude/mod/hooks/register.test.tsx`; `claude plugin test src/claude/mod` runs them
alone. A new one has to be named in `claude-mod.test.ts`, with the sentences it covers. The kit cannot switch
sessions, start a turn or draw the terminal: that needs a real session.

What the simulated screen cannot show is whether the real terminal sends `⌘P`, and how it all looks.
