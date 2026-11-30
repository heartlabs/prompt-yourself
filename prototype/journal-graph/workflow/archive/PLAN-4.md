# Plan — iteration 4

> completed 2026-11-30

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

## Steps

1. **`src/extension.ts` — one proceed body.** Move the body of the `/proceed` command handler into
   `async function proceed(raw: string, ctx: ExtensionContext, carried?: string)`. The registered
   command keeps its `description` and `getArgumentCompletions` and calls `proceed(raw, ctx)`; every
   guard (`enabled`, repair, `parseCommandArg`, the mid-turn refusal) stays inside `proceed`, so the
   shortcut cannot skip one. Type the shared context as `ExtensionContext` (nothing in the body
   needs the command-only extras; `waitForIdle` is already reached through the existing optional
   cast). No behaviour change on the command path.
2. **Two shortcuts, one handler.** Beside the command: `const KEY_DESCRIPTION = "Advance the
   workflow with what the editor holds (same as /proceed)"`, then `pi.registerShortcut("super+p",
   { description: KEY_DESCRIPTION, handler: proceedWithEditor })` and the same for
   `"ctrl+alt+p"`. `/hotkeys` lists both from that description.
3. **`proceedWithEditor(ctx)`**: read `ctx.ui.getEditorText()` through an optional-capability check
   (same house style as `waitForIdle`) so a non-TUI context yields `""`; `const carried =
   text.trim() === "" ? undefined : text` — the emptiness test trims, the message carries the text
   **unchanged** (spec: exactly as the human wrote it); then `await proceed("", ctx, carried)`.
   The editor is cleared inside `proceed`, not here, so the clearing happens only where the text
   was actually handed over.
4. **Carry it in `proceed`.** After `guardedMove` returns, carry only when all three hold: the move
   really happened (`moved || states[current] === to`), `carried !== undefined`, and
   `chatEffect(to) !== "swallow"` — an extension-sent message is not swallowed by the `input`
   handler, so carrying text into `S7` would start a turn in a state that owns no input. On a
   carry: clear the editor with `ctx.ui.setEditorText("")`, then `await announce(ctx, from, to,
   carried)`. The `abort` and `switch` and `selector` and `error` branches never carry.
5. **Delivery — line first, then the human.** Give `announce` an optional `carried` and pass a
   `startTurn` flag down to `sendTurn`/`sendNotice`. Without carried text, nothing changes. With
   it: the transition's own line is sent with `triggerTurn: false` (or, where the transition has no
   line, nothing is sent) and then `pi.sendUserMessage(carried)` is what starts the run —
   `{ deliverAs: "followUp" }` only if `ctx.isIdle()` is somehow false, so the call cannot throw.
   One message composition point (`sendTurn`) gains the flag; no second copy of the handover text.
6. **`test/extension.test.ts` — make the invariant testable, not softer.** The fake `pi` gains
   `registerShortcut` (a `shortcuts` map, exposed) and `sendUserMessage` records into a
   `userMessages` array instead of throwing; `SessionState` gains `editorText` with
   `getEditorText`/`setEditorText` on the fake `ui`. New tests:
   - both keys registered, same non-empty description, handlers identical;
   - `S1` + `"my intent"` → `S2`: exactly one user message whose content is `"my intent"` and
     nothing else, it is the last recorded message, the handover line before it has
     `triggerTurn: false`, and the editor is empty afterwards;
   - empty editor → no user message at all, editor untouched, handover line unchanged from today;
   - the command path with text in the editor (`/proceed` typed, editor holding text) → the text is
     not consumed, no user message, editor untouched (this replaces what the old throwing stub
     protected);
   - `S3` + text → error, no user message, editor untouched;
   - `S6` + text → `S7` with the notice only, no user message, editor untouched;
   - mid-turn (`idle: false`) + text → refusal, no user message, editor untouched;
   - text `"/proceed q"` → recorded verbatim as one user message, nothing else sent.
7. **Untouched**: `machine.ts`, the state table, the iteration records, the badge, the scope
   machinery, `specs/`. The shortcut is `/proceed` with a payload, not a second way to advance.

## Verification

- `cd workflow && npm run check` — typecheck plus the whole suite, old and new. Every existing test
  must pass unmodified except for the harness fields added in step 6.
- Deliverability of `⌘P` is *not* provable by tests; the spec's manual check 16 covers it in `S6`,
  and reports which of the two keys arrives so the other can be deleted.
- Manual TUI checks are `S6` work, not `S4`: state them as not run in the report.
- Report what changed, what `npm run check` said, and what was not verified.
