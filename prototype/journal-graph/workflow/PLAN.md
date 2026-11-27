# Plan — workflow plugin

The technical plan for the work currently open on the plugin.

`README.md` is the spec. Where this plan and the README disagree, the README wins and we stop. Gaps between the spec and the code live in `TODO.md`; host-side traps in `GOTCHAS.md`.

No plan is open right now. This file is not a backlog and not a build log: it holds one iteration at a time and is replaced when that iteration is done — decisions that stay true move into the README.

**Waiting on data:** whether the state prompt should stop being a system-prompt section, because
on DeepSeek every state transition rewrites the leading system message and re-bills the whole
conversation. Measurements, the trace, the evaluation steps and the three options are in
[`CACHE.md`](./CACHE.md). Pick that up before starting anything else on the plugin.
