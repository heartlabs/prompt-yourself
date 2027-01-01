# Pi plugin

## Context

This file locks into the spec set what is specific to pi.

*See also:* [Workflow](./workflow.md)

*See also:* [Harness](./harness.md)

*See also:* [Interface](./interface.md)

## The plugin

- The pi plugin, called the plugin in this file, implements the harness for pi.

## The key

- The key for `/proceed` is `⌘P` (`super+p`), with `⌃⌥P` (`ctrl+alt+p`) registered beside it as the
  fallback.
- The user message the key sends has pi's message type for text the human typed.

## Turning the workflow off

### Rules

- pi's `/reload` ends the effect of `/workflow disable`.

## The tools pi provides

### Rules

- The plugin never disables a read-only tool the human configured.
- Where the shell needs approval, the agent runs a command through a shell tool called
  `bash_approved`.
  The plugin asks the human to approve every command of that tool.

## Message types

### Rules

- The plugin's own messages are displayed custom messages.

## Where the stored data lives

### Rules

- The plugin stores the open iteration of each scope outside the repository, one file per scope,
  at the path `artifacts.md` names.
- The plugin stores what `harness.md` keeps across a restart for each session in pi's session file,
  one entry per session.

## Pi UX

- The plugin shows the badge on the editor's bottom border: right-aligned, flush with the terminal
  edge, just below the input.

## Headless modes

### Rules

- `print` (`-p`) and `json` cannot show a dialog, so the workflow stays off there.
- When headless mode keeps the workflow off, the plugin adds one line on stderr to indicate that.
  *Why:* an agent may use headless mode to test its own changes and may forget to turn the workflow
  on.
- Headless mode keeps the workflow off for the whole session, not per scope.
- `PI_WORKFLOW=1` turns the workflow on for that invocation, and the human still cannot fire the
  events that need a key.
- `rpc` has dialogs, so the workflow governs there as usual.
