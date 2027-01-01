# Claude plugin

## Context

This file locks into the spec set what is specific to Claude Code. The Claude plugin runs beside the
pi plugin on the same project. Claude Code brings features the pi plugin never meets: subagents,
background work, a plan mode of its own and a rewind of the conversation.

In Claude Code, `/clear` starts a new session and keeps the old one, which the human can resume.

*See also:* [Workflow](./workflow.md)

*See also:* [Harness](./harness.md)

*See also:* [Interface](./interface.md)

## The plugin

- The Claude plugin, called the plugin in this file, implements the harness for Claude Code.
- The workflow governs only sessions in the terminal. In every other session, headless ones
  included, the workflow stays off.

## The key

### Context

Claude Code never passes a key with `⌘` to a plugin. The human's own keybindings can bind such a key
to a slash command. Many terminals do not send `⌘` at all, hence the fallback.

Claude Code's transcript names the plugin as the sender of a text the plugin sends for the human. In
such a text, Claude Code expands no `@file` mention, attaches no pasted image and leaves a
placeholder as it is.

### Rules

- The key for `/proceed` is `⌘P` (`cmd+p`), with `⌃⌥P` (`ctrl+alt+p`) beside it as the fallback.
- The human binds both keys to `/proceed` in Claude Code's keybindings.
- The plugin never modifies the human's keybindings.
- A shortened text is a text that the input shows as a placeholder, such as
  `[Pasted text #1 +68 lines]`.
- When the input holds an `@file` mention, a pasted image or a shortened text, the plugin ignores
  the key: the state does not move. A notification tells the human why the plugin ignored the key.
  *Why:* the agent would receive the message without the file, the image or the full text.
- When the plugin cannot send the text, the text returns to the input. A notification tells the human
  why the plugin did not send the text.
- Text the human typed after the key press stays in the input, behind a returned text.

## Turning the workflow off

- Claude Code's `/reload-plugins` ends the effect of `/workflow disable`.
- After `/workflow disable`, the last state section MAY stay in the model context.
  *Why:* Claude Code lets no plugin take a message back. This is a deliberate exception to
  `interface.md`, where `/workflow disable` turns every feature of the harness off.

## Resetting the model context

### Context

A plugin can replace the conversation only through Claude Code's own `/compact`. Claude Code then
shows the command and its result in the transcript. These are the compaction lines.

### Rules

- A reset of the model context MAY add the compaction lines to the transcript.
  *Why:* Claude Code lets no plugin hide these lines. This is a deliberate exception to
  `harness.md`, where a reset leaves the transcript unchanged.

## The badge

- The plugin shows the badge at the right end of Claude Code's footer.

## Tools

- The shell tool is Claude Code's own `Bash` in every state.
- Where the shell needs approval, the plugin runs a command without approval when the `Bash` tool's
  own check classifies the command as read-only. The human approves every other command.
- When the plugin fails to decide on a tool call, the plugin refuses the call.
  *Why:* Claude Code runs a call whose check fails.
- In repair mode and while the workflow is off, the plugin itself refuses no tool call.
- In `S1` and `S2`, the agent SHOULD ask a question that has a few clear answers through
  `AskUserQuestion`.
  *Why:* the human answers a choice faster than an open question.

## Permission modes

### Context

A permission mode is Claude Code's own setting for which tool calls run without a prompt. The human
switches the mode with a key, and Claude Code offers, among others, a mode that prompts, a mode that
accepts edits, a mode in which a second model judges the calls, and plan mode.

The states already answer the same question, so a mode has nothing left to decide. A plugin can
overrule every mode but plan mode, and a plugin cannot set the mode itself.

### Rules

- The state decides whether a tool call runs, needs approval or is refused. The permission mode
  changes none of these decisions.
- Where the shell is free, the agent's edits and commands run without a prompt.
- A deny rule in the human's Claude Code settings still refuses a call, in every state and in repair
  mode.
- While the workflow is on, the plugin refuses every switch of the permission mode by the human.
- The plugin disables `EnterPlanMode` in every state.
  *Why:* Claude Code's plan mode competes with `S1` to `S3`.
- When the workflow is on in a session that is in plan mode, the plugin tells the human to turn the
  workflow off, leave plan mode and turn the workflow on again.
  *Why:* Claude Code lets no plugin allow an edit in plan mode, so `S4` cannot work there.

## Subagents

- A subagent is an agent that another agent starts inside the same session.
- Every rule on the tools of the agent applies to a subagent.
- The tool that starts a subagent is read-only.
  *Why:* the plugin checks each call of the subagent itself.
- The plugin refuses every event from a subagent.
  *Why:* only the agent the human talks to knows whether the work is done.

## Rewind

- A rewind takes the conversation of a session back to an earlier message.
- The plugin refuses a rewind to a point before the session's latest accepted event.
  *Why:* the agent would forget an event that still holds on disk.
- An allowed rewind changes neither scope's state nor any open iteration.
