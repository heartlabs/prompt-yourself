# Slash commands

- **`/proceed`** — the forward step at every human gate except `G8`, which the `S7` selector
  decides.
- **`/proceed q`** — short circuit: leave before the remaining gates. Each state's Transitions say
  whether it applies there.
- **`/proceed n`** — abandon the current scope's pass → `S1`. An iteration has its plan marked
  `aborted` and the iteration ended; a pass without an iteration is dropped. Nothing in the other
  scope is touched.
- **`/proceed s`** — switch to the session owning the current scope's iteration. The slash command
  is a noop with a warning when that is the current session, and an error when nothing is
  unfinished.
- **`/workflow`** — reports both scopes, like `workflow_state`.
- **`/workflow improve`** / **`/workflow project`** — switch scope (see the scopes file). Both are
  available in every state, from either scope, and both are rejected in `S8` and while the workflow
  is disabled.
- **`/workflow repair`** — forces repair mode from any state.
- **`/workflow enable`** / **`/workflow disable`** — the workflow switch.

Chat is the default input and changes nothing, with one exception: in `IDLE` any message starts an
iteration. `S7` uses a selector instead of a slash command.

Three dialogs are each decided with a single keypress: the `S7` selector, the `S6` conflict dialog
(*switch* / *close and continue*), and the bash approval. The approval shows the shell command, its
purpose and its reason.

The most common slash command has a key: `⌘P` (`super+p`), with `⌃⌥P` (`ctrl+alt+p`) registered
beside it as the fallback. Both are `P` for proceed, and pi and the terminal do not take either.
The pair is literal and belongs to the plugin, not to `keybindings.json`, so rebinding is a code
change. `/hotkeys` lists both, and a key that turns out not to be delivered is removed rather than
left dead.

The key above runs the same slash command as typing `/proceed`: same guards, same errors, same
messages, no argument. `q`, `n` and `s` still have to be typed. The key carries the editor with it.
The state moves first, under the rules of its row. When the state moves, the plugin sends the text
in the state that the state moved to, as the human's own message (see Transition messages). When the state does
not move, the text stays in the editor untouched: an error, the refusal mid-turn, `S7`'s selector.
The text also stays when the state lands where chat is swallowed (`S6` → `S7`). An empty or
whitespace-only editor makes the key indistinguishable from `/proceed`.

## Transition messages

- A slash command never reaches the model, so every state change that a slash command causes writes
  one line into the transcript. The line names the new state and what to do, or not to do, there.
- The line is a displayed custom message, not a user message. A missing transition message can
  therefore be seen while the workflow itself is being worked on.
- The split is a rule. A user message is only ever text the human typed and submitted, exactly as
  written, with nothing added. Everything the plugin says is a displayed custom message. The one
  exception is the editor text the `/proceed` key carries (see the slash command list above).
- Where the destination expects the agent to act now, the line starts a turn with it. The cases:
  `S1` → `S2`, `S2` → `S3`, `S5` → `S4`. The exception is a key that carried text: the line is
  written without starting anything, and the human's message starts the turn.
- Everywhere else the line starts no turn: `IDLE` → `S1`, `IDLE` → `S5`, `S6` →
  `S5`, `/proceed n` → `S1`. `S5` waits for the fix to be described, and `S1` waits for the human
  to talk.
- **A scope switch starts no turn, whatever state the switch lands in.** *Why:* switching is the
  human moving to speak. A turn would get in front of the message they came to type, or ask them
  something they did not ask. So the switch writes one line and stops. For `S1` –`S4` the line says
  the session is in the `<scope>` scope, still in `<state>`, and the work on disk is unchanged.
  Continue the work when the human says to. For `S5`, `S6` and `S7` the line is the state's ordinary
  transition message, and for `IDLE` the switch writes nothing at all. The agent's next turn is the human's next
  message, read with
  that state's own prompt. A paused `S2` –`S4` therefore waits for the human instead of resuming on
  its own.
- A change into `IDLE` writes no transition message. `IDLE` is the one state where any message moves the
  machine, so the line would first be read in `S1`, where it no longer applies. Silent for that
  reason: the `S7` selector going to `IDLE`, and a switch into `IDLE`.
- Agent-owned moves do not notify: `S3` → `S4`, `S4` → `S6`, `S3` → `S1` and `S4` → `S3` all happen
  inside a turn.
- A state-changing slash command is refused while a turn is running, and a typed message aborts
  nothing; the human waits or presses Esc. `/proceed n`, `/workflow improve` and `/workflow
  project` are the exceptions: each aborts the run first. Because no turn runs during a move, the
  plugin always sends the transition message from an idle session.
