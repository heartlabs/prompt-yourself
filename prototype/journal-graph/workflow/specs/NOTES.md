Temporary scratch pad file - delete after current iteration

## To move out of the spec set

Process, not requirements. Move to `../TODO.md` or a `DEVELOPING.md` as soon as a state may write
outside `specs/`.

`.pi/settings.json` lists `../workflow`, which resolves through `workflow/package.json`, so every
interactive session started in the project folder is governed, in both scopes. pi asks for project
trust the first time.

- **The iteration record files** can be deleted. That clears ownership in that scope without
  touching any session, and forgets the iteration id. The repair notification prints the path, which
  is the moment the human needs the path.
- **Request trace**: the trace exists so that a lost provider cache can be attributed afterwards,
  and the plugin never reads the trace back. One file per project, one line per model request.
  Delete the trace whenever the human likes, and
  `node workflow/tools/cache-report.mjs <session-dir>` prints the cache losses it can see.
- **One host warning is muted**: pi scans ancestor directories for `AGENTS.md`, and macOS denies
  access to `/Users/heartlabs/dev/prompt-yourself/AGENTS.md`. pi logs that warning with
  `console.error` while the TUI is live, which wipes the footer. `src/quiet.ts` drops exactly that
  message for files outside this project. Granting the terminal access to the parent folder, or
  removing its `AGENTS.md`, would make the hack unnecessary.
- **Gaps**: `../TODO.md` lists what the spec describes and the code does not do yet.
  **Tests**: `cd workflow && npm run check` runs the typecheck plus the tests. The tests cover the
  transition table, permissions, transition messages, iteration records, artifacts, scopes and the
  handlers.
- **Manual checks**: some behaviour only shows in a TUI. When a change touches the badge, the
  dialogs, the iteration records, the scope machinery, the tools or the shortcut, suggest manual
  checks to the human.
