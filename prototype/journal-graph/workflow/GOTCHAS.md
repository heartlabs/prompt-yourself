# Gotchas

Traps found while building this plugin, mostly in pi's host code rather than in
`src/`. Each entry: what you see, why it happens, what we do about it. Paths refer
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

## A custom editor must pass `embedWorkingStatus: true`

pi builds its default editor as
`new CustomEditor(..., { paddingX, autocompleteMaxVisible, embedWorkingStatus: true })`
(`dist/modes/interactive/interactive-mode.js`, ~line 453). If a replacement
editor omits it, `isEmbeddedStatus()` is false and pi moves its working spinner
out of the editor's top border into the separate `statusContainer` row — the
footer shifts down one line, the cwd line is clipped and a stale row appears.

`setCustomEditorComponent()` copies padding, autocomplete size and border colour
from the default editor, but **not** `embedWorkingStatus`; pass it yourself in
`super(...)`.

## `@earendil-works/pi-tui` is a virtual module at runtime

`dist/core/extensions/virtual-modules.js` maps it to the host's own copy, so
subclassing `CustomEditor` from it works and uses the running pi's classes. Keep
it as a dev dependency for types only; never bundle a second copy.

## pi prints some startup warnings straight into the live TUI

`dist/core/resource-loader.js` scans ancestor directories for `AGENTS.md` /
`CLAUDE.md`. An unreadable one (macOS TCC) produces
`console.error("Warning: Could not read …")` *after* the TUI has drawn, which
overwrites footer lines. There is no setting to turn this off.
`src/quiet.ts` filters exactly those messages for paths outside the project.

## This machine: no tmux, no screenshots

`tmux` is not installed, `screencapture` fails (no Screen Recording permission),
and `~/Desktop`, `~/Downloads` and `~/dev/prompt-yourself/AGENTS.md` are blocked
by TCC. Driving the interactive TUI from a pty with `script` hangs: pi does not
exit on piped key presses, so a capture run never terminates. Verify the TUI by
asking the human; do not burn time scripting it.
