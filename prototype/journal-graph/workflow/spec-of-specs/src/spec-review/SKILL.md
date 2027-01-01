---
name: spec-review
description: Reviews a spec set, or one change to it, against the spec of specs, and reports the defects without changing anything. The request has to name the mode, `diff` (one change) or `all` (the whole spec set).
---

# Spec review

## The mode comes first

Whoever requests a spec review names the mode. When the request names no mode, the agent asks for the mode and
reviews nothing. Do not guess the mode from the situation.

## Rules

- A **spec review** checks a spec set against the rules of `spec.md`, in the mode `diff` or in the mode `all`.
- In the mode `diff`, a spec review reports each defect that a change to the spec set introduces. When the change
  contradicts unchanged text, the change introduces the defect.
- In the mode `diff`, a spec review does not report a defect that existed before the change.
- In the mode `all`, a spec review reports each defect of the spec set.
- A spec review reports a defect with the file, the words and the violated rule.
- Every change to a spec set SHOULD undergo a spec review in the mode `diff`.

The review is read-only: report, and change no file.

## Files

The paths below count from the folder this file is really in. The skill may have been loaded through a link, so
resolve that folder first, with `realpath`.

- `../../specs/spec.md`: the rules to check against.
- `../../specs/spec-review.md`: what a spec review is.
- `../check.ts`: the check of the rules a program can decide.

## Steps

1. Read `spec.md` and `spec-review.md` in full. Cite the rules from there, not from memory.
2. Settle what is under review. When the request names no spec set, take every spec set the change touches in the mode
   `diff`. In the mode `all`, ask when the project has several.
3. In the mode `diff`, get the change: the diff of the spec set against the last commit, or against the base the request
   names. `git diff` leaves out untracked files, so list them with
   `git ls-files --others --exclude-standard` and count each as new text. When there is no
   change, say so and stop.
4. Read every file of the spec set in full, in both modes. A change can contradict text the diff does not show.
5. Run `node <folder>/../check.ts <folder of the spec set>`. It reports the whole spec set: in the mode `diff`, keep only
   what the change introduces. Look at each finding before you believe it.
6. Read for the rules a program cannot check. Take them one by one; do not stop at the first defects.
7. Look at the other spec sets of the project for a rule that contradicts one under review (rule 17). The same word in
   another sense is no defect there (rule 4).
8. Go back to the place of each finding and try to refute it: read the rule again, its exceptions, and the text around the
   words. Drop what does not hold, and what is a matter of taste.
9. Report.

## Report

The most important defect first: a contradiction or a gap that leads to wrong work weighs more than a matter of form.
For each defect:

- the file and the line,
- the words, quoted,
- the violated rule by its number, or the text it contradicts,
- in one sentence, what goes wrong when it stays.

Finding nothing is a valid result: say so. Close with the mode, the spec sets and the base of the change, and with
what you did not check.
