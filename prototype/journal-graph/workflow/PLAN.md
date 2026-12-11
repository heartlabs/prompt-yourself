# Plan — iteration 16

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- The finished plan moves to `archive/PLAN-<id>.md` when the iteration ends.
  The next iteration starts from this template again.

## Scope of the work

Last iteration aligned the eight spec files one at a time, roughly sixty edits deep, and never read
the set straight through afterwards. This iteration does that read-through and fixes what it finds.

Every edit lands in `workflow/specs/`. The code is assumed stale and stays untouched: `IDLE` and the
old vocabulary in `src/` are a separate item, not part of this plan.

## Steps

1. Read the eight files end to end in README order, changing nothing: `specs/README.md`, then
   `spec.md`, `glossary.md`, `workflow.md`, `harness.md`, `pi-plugin.md`, `artifacts.md` and
   `spike-iterations.md`. Write each defect found into `## Findings` below as `fix` or `ask`.
   *Why:* a defect read straight through is the only defect that sees both sides of a rule.

2. Apply four checks to every state section of `workflow.md`, because each state's rules were
   rewritten alone:
   - every event the state accepts has its effect stated;
   - every event the machine routes elsewhere is in the state's rejection list;
   - no state claims to refuse `human: abandon` or a scope switch;
   - no rule repeats another file's rule.

3. Apply three checks to the rules written last iteration and never re-read: the new `Iterations`
   rules, the `Persistence` section of `harness.md`, and `artifacts.md`'s About.
   The first two must obey the style rules: one rule per sentence, an actor in every rule, no
   requirement in `About`.

4. Fix the one known open defect: `pi-plugin.md`'s `S7` paragraph still offers
   `human: work on the workflow` as one of the selector's two choices. Rewrite it so the switch reads
   as a switch and `G8` as the transition.
   Verifiable: the paragraph no longer reads as a transition, and `workflow.md`'s `S7` table is
   unchanged by this step.

5. Check the three places that touch the plan file from different angles: the rule that writes
   `PLAN.md` (`workflow.md`, Iterations), the rule that constrains its content (`workflow.md`, `S3`),
   and its row in `artifacts.md`. All three must describe one file, one path and one lifetime.
   Verifiable: quote each of the three in the report, showing agreement.

6. Fix the `fix` findings, one defect per edit, in the file that holds the defect. Leave every `ask`
   finding unfixed and report it instead.
   If a `fix` turns out to need a decision, stop and report it as an `ask`.

7. Re-read every edited section directly after its edit. A statement that only makes sense with the
   paragraph above it counts as a new defect.

## Findings

Fixed in this iteration, each in the file that held it:

1. `spec.md` rules 1 and 5 were single unwrapped lines, with one sentence broken across the wrap.
2. `spec.md` Conventions `About` had a trailing space after "them.".
3. `workflow.md` Context item 2 read "what is expected in a given phase and write tools are
   disabled", missing the comma and using "or" where the two phases both count.
4. `workflow.md` S2 held a permission and two `SHOULD`s in one bullet: the hand-edit permission is
   now its own bullet, the check-for-a-hand-edit rule carries its reason.
5. `workflow.md` S5 rejected every agent event with "a quick pass has no plan to work through",
   which is false for a quick pass that starts inside an open iteration.
6. `workflow.md` S6 Purpose ran on unwrapped past the paragraph.
7. `workflow.md` S7 rejected "a dismissal", which names no event, and said there is "no free-text
   way out", which is wrong for a slash command. Both now name the event and its outcome.
8. `workflow.md` S8 opened with "Repair mode is the only entry.", a fragment with no actor.
9. `harness.md` never used the term `transition message` in the section the glossary points at.
10. `harness.md` wrapped the scope sentence of the state section mid-clause after an edit.
11. `pi-plugin.md`'s `S7` selector named the scope switch as one of two choices, which read as a
    transition (plan step 4).
12. `pi-plugin.md` Pi UX said "warning at `S6`" beside "success in `S4`".
13. `spike-iterations.md` used "the folder" before naming it, and the `MAY` that writes throwaway
    code sat outside the list of rules about the folder.
14. `glossary.md` said a spike iteration gains information "to help making a decision".

Needs a human decision, therefore not fixed:

- `A1` `spec.md` rule 21 carries two rules under one number, the bold rule and the present-tense rule.
  Splitting it renumbers rules 22–25 and the glossary pointers to rules 23, 24 and 25.
- `A2` `spec.md` rule 5 defines verbs and adjectives "in the spec file that defines the term in
  detail", while rule 3 says every term is defined once, in the glossary. Either the two senses of
  "term" differ or the two rules contradict each other.
- `A3` `pi-plugin.md` Pi UX states a colour for `S1`–`S6` and none for `S7`.
- `A4` "user message" is pi's message type and appears in `pi-plugin.md` three times and in the
  glossary's `turn` row, but no term defines it, and `human` is the defined actor.
- `A5` Rule 19 asks every event's outcome to be stated, while the `Transitions` sentence says a
  message the machine does not route moves nothing. So a state need not list an event another state
  owns, such as `human: back to aligning` in `S2`. Decide whether the global sentence is enough.

## Verification

Gates the change must pass, in this order:

1. `git status --short` names no file outside `workflow/`. A code file in that list means step 6
   overshot the scope.
2. Every `ask` finding is in the report and none of them is fixed in the spec.
3. `rg -n "G0|virtual root|spike spec|Guidelines" workflow/specs` returns nothing. This catches the
   vocabulary the alignment pass replaced.
4. `rg -n "\buser\b" workflow/specs` returns only "user message" in `pi-plugin.md`, or nothing.
5. `rg -n "^.{104,}$" workflow/specs` returns no line whose sentence is over 25 words when read. The
   grep finds candidates; the reading decides.
6. Every link target exists: `rg -o "]\(\./[a-z-]+\.md" workflow/specs | sort -u` against
   `ls workflow/specs`.
7. Every file of the set is reachable from `specs/README.md` (rule 1).
8. The report states what changed, how it was verified, what was not verified, and every `ask`.

Gates 1, 3, 4, 5 and 6 are read-only commands, and `S4` gives the shell freely. A hit in 3 or 4 means
replaced vocabulary survived somewhere; step 6 fixes it before the report. A hit in 6 means a link
points at a file that does not exist; the link is the defect.

Not covered, stated so `S6` does not expect it: the code side, a test per requirement (rule 22), and
any defect that needs a human decision.
