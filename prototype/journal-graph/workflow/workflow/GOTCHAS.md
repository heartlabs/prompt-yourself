# Gotchas

Traps found while building this plugin, mostly in the hosts' code rather than in
`src/`: pi first, Claude Code [at the end](#claude-code). Each entry: what you see, why it happens, what we do about it. Paths refer
to the installed pi at `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent`.

## A stale row appears below the input and survives until pi restarts

**Symptom.** The bottom block shows a line that mixes old and new content: the
cwd path on the left, the tail of a previous stats line on the right
(`… • hig`), often with one leftover character in a different colour. The
correct stats line sits below it. Restarting pi clears it; `/reload` does not —
reloading is itself one of the triggers, so expect it to come back every time we
reload during development.

**Cause.** The footer's height is not constant: `FooterComponent.render()`
returns `pwdLine` + stats line, plus a third line whenever an extension has a
status (`dist/modes/interactive/components/footer.js`, `getExtensionStatuses`).
`pi-exa` sets one at `session_start` (`"Checking Exa MCP..."`, then
`"exa deep search: on"`), so the footer grows and shrinks during startup. When
it shrinks, the rows below shift and the vacated row is not repainted, leaving
the previous frame's content. The bright character is residue: everything the
footer draws itself is dim, so a bright cell cannot be footer output.

Observed after: a normal start that went through the status change (until the
next restart), and `/reload`. `/reload` re-runs `session_start` and swaps the
editor, so it moves the same bottom block again.

**Second shape of the same thing.** After `/reload`, the
`Reloading keybindings, extensions […]` notification does not go away: it stays
on the line just above the editor's top border, and only disappears once the
input grows past one line and pushes the editor up over that row. Again a row
that nothing repaints after the block below it moved.

**Not ours.** The artifact survives `/workflow disable`, i.e. with our editor
fully uninstalled, and the stuck notification is pi's own `showStatus` output. It
is a host renderer issue.

**What we do.** Nothing in code — it is cosmetic and self-healing, and mostly an
inconvenience during development. Never assume a fixed number of footer lines,
and never write into them (see below). Check the bottom block after a restart,
not after `/reload`.

## Never replace the footer

`ctx.ui.setFooter()` replaces the whole footer component, including lines other
plugins write to. `ctx.ui.setStatus()` always renders on its own footer line and
changes the frame height (previous gotcha). Our state label therefore lives on
the editor's own bottom border. To clear a status, pass `undefined`:
`setExtensionStatus` only deletes on `undefined`, an empty string keeps the line
(`dist/core/footer-data-provider.js`).

## Do not bring an editor of our own for the badge

`ctx.ui.setEditorComponent()` creates a new editor and drops the input history, another extension's
editor, and, without `embedWorkingStatus: true`, the place of the working spinner. The badge is
therefore drawn by a patch of `renderBottomBorder` on pi's own `CustomEditor` (`src/pi/badge.ts`),
once per process. `renderBottomBorder` is no public interface: when the badge is gone after a pi
update, look there first. `test/runtime/terminal.test.ts` fails in that case.

A dialog takes the editor's place, and the badge with it. The `S7` selector is pi's own
`ExtensionSelectorComponent`, so its `render` carries the same kind of patch; the approval dialog is ours and
draws the badge itself.

## `/reload` puts the editor back over an open dialog

pi drops the dialogs of the old extensions without answering them, runs `session_start`, and then
shows the editor. A selector opened inside `session_start` is hidden by it, so ours opens one tick
later. Whoever can type in `S7` has no selector in front of them, however it got lost: every typed
input drops the old one and opens it again.

## What pi handles before any extension sees it

pi's own commands (`/model`, `/session`, `/tree`, ...) reach no extension hook. In `S7`, where only a choice
counts, the plugin therefore takes the submit key itself (`ctx.ui.onTerminalInput`) while the editor has the
keyboard, and lets only `/proceed` and `/workflow` pass. That includes `/reload` and `/quit`: choose first, or
quit with the key. pi's key handlers would come too late, and a stopped `!` command would still be recorded as
cancelled in the transcript.

## pi does not tell what becomes of a message a plugin sends

`pi.sendUserMessage()` returns nothing. Its message can wait behind another extension's `agent_settled` hook,
another extension can take it, or no model is there. `AgentSession.prompt()` does report it
(`preflightResult`), so `src/pi/sending.ts` patches that method, once per process. A message that pi puts off
comes by a second time with the same options, which is how it is recognised.

## Several tool calls ask at once

pi runs the calls of one message in parallel and puts a new dialog over the open one. A held key would
answer all of them. `askHuman()` therefore opens one dialog at a time, and pi's frame cuts a dialog that
is too tall at the bottom without a sign, so keys and hints stand at its top.

## `@earendil-works/pi-tui` is a virtual module at runtime

`dist/core/extensions/virtual-modules.js` maps it to the host's own copy, so
patching or subclassing `CustomEditor` reaches the running pi's classes (`pi-coding-agent` is mapped the
same way). Keep both as dev dependencies for types and tests only; never bundle a second copy.

## pi prints some startup warnings straight into the live TUI

`dist/core/resource-loader.js` scans ancestor directories for `AGENTS.md` /
`CLAUDE.md`. An unreadable one (macOS TCC) produces
`console.error("Warning: Could not read …")` *after* the TUI has drawn, which
overwrites footer lines. There is no setting to turn this off.
`src/pi/console-filter.ts` filters exactly those messages for paths outside the project.

## pi checks all tool calls of one message before it runs the first

Two tool calls in one message, `workflow_advance` and then `write`: pi runs the `tool_call` hooks of
both first, while the old state still holds, and then runs both at once. The write would pass with
the permissions of a state the workflow has already left. `workflow_advance` therefore carries
`executionMode: "sequential"`, which makes pi check and run the calls of that message one by one.
Do not remove it.

## The plugin's module state does not belong to a session

`/new`, `/resume`, `/fork` and `/reload` run the plugin's factory again, and `/reload` also loads the
modules again. What has to outlive that inside one pi process (off, repair mode, an arrival at the
owner) lives in `src/harness/memory.ts` on `globalThis`. After a session switch, the old `pi` and
`ctx` throw: do nothing with them after `switchSession()` came back with `cancelled: false`.

## pi writes no session file before the first message

A session in which nobody typed yet exists in memory only, so its state is gone when pi ends. A
started iteration suffers only when pi is killed during the very first turn of a session: then the
iteration is open and its owner is gone, and `human: go to owner` leads to repair mode.
`switchSession()` to a file that does not exist silently opens an empty session; the harness checks
for the file first.

## A compaction clears the screen, a context edit does not

When a compaction entry is appended, pi's interactive mode clears the chat and draws only what the
compaction keeps. The reset at `S3 → S4` therefore hides each entry from the model with a `context_edit`
of its own (`replacement: null`), at `turn_end`. The screen and the session file keep the conversation.

pi takes such an edit for messages only. For a `!` command of the human or the summary of a compaction or
branch it refuses the edit, and with it every other entry of that `turn_end`, with no more than an error line.
The same goes for an entry another extension adds at the same `turn_end`, which is not stored yet. `resetEntries` leaves
those out, and `sinceReset` drops them from each request instead. `compactSinceReset` keeps a later compaction from
carrying them past the reset, in its text or its list of files.

## This machine: no tmux, no screenshots

`tmux` is not installed, `screencapture` fails (no Screen Recording permission),
and `~/Desktop`, `~/Downloads` and `~/dev/prompt-yourself/AGENTS.md` are blocked
by TCC. Driving the interactive TUI from a pty with `script` hangs: pi does not
exit on piped key presses, so a capture run never terminates. Do not script the
binary. Run pi's `InteractiveMode` on a simulated screen instead: `test/support/terminal.ts`.
Ask the human only for what a real terminal decides: key presses and looks.

## Claude Code

Seen with Claude Code 2.1.352. Its types say what an event carries; this is what they do not say.

- **A failed hook is skipped, and the call it guarded runs.** Every hook that refuses something has a
  `.catch` that refuses too. `claude plugin validate --json` lists the ones without.
- **`/reload-plugins` keeps the mod's memory** when no file changed. A hook on the command itself ends
  off and repair mode.
- **`/clear`, `/resume` and `$.session.load` raise no `session.start`.** Every question reads the session id anew.
- **`$.session.load` is refused inside a command** and works from a timer after it.
- **`!` commands bypass `prompt.submit`** and start a turn, so they get their state section at Enter
  (`ui.key`, `chat:submit`). In `S7` that Enter is taken, as it is for every command but our own.
- **An opened pane with focus takes the rest of a typed sentence, and its Enter.** On a letter, the `S7` selector
  therefore opens without the keyboard, and Enter hands it over. Claude Code does that only over an empty prompt
  box, so the mod takes the text out first and puts it back after `S7`.
- **A pane nobody asked for stays hidden in a narrow terminal** (below 110 to 144 columns). After a command or
  a key of the human it shows at any width.
- **A toast is cut after three short lines.** Refusals are in a pane.
- **A task killed in the task list raises no event.** `classic.Stop` lists what still runs, so until the
  turn ends the build gate can refuse once too often.
- **"Restore code" alone in `/rewind` raises no `session.load`.** The conversation stays, so it is no rewind.
- **`skipped: re-entry` in the debug log is no failure.** A hook does not run for a call the mod itself made.
- **A mod's own hook does not hear the mod's own call**, but it hears what the engine raises. After
  `$.session.compact()`, Claude Code would write a summary without asking us; the `/compact` command, run by
  `$.command.run`, makes a compaction that reaches our `session.compact` hook.
- **`session.compact` accepts no empty list**: Claude Code then writes its own summary. One assistant message
  without text works, and the model does not get it. The plan follows as a hidden message with the next prompt.
  The `/compact` command and its "Compacted" line stay on the screen.
- **A row appended in `turn.start` is one request late in the main conversation**, and in time in a subagent. The
  main conversation gets its section before the prompt is submitted.
- **`$.prompt.submit()` resolves after `turn.start`**, or when no turn comes of it. So a prompt waits for its turn
  exactly until then. A running command cannot call it, except with `consent` for a command the human typed. That
  call resolves too early, as soon as the prompt is queued, so the mod sends its prompts after the command.
- **The answer of a command reaches the model behind the mod's hidden messages**, whichever came first. After `S7`,
  the agent would read "now S1" and then "now S7". So the way into `S7` is announced by a hidden message too.
- **A hidden message cannot be taken back.** After `/workflow disable` the last state section stays in the
  conversation; the line about "off" after it tells the agent that no limit applies.
- **The conversation changes only between turns.** A compaction rejects while a turn runs, and
  `turn.step` does not carry the messages. The reset at `S3 → S4` therefore ends the agent's turn.
- **The state section is a hidden message, not part of the system prompt.** A change of the system prompt
  makes the model read the whole conversation again.
