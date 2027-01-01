# Spec review

## About

How a spec review finds the defects of a spec set, and which tools support the work on a spec set.

*See also:* [How to write a spec](./spec.md)

## Spec review

### Context

Code and tests build on the spec set, so a defect in a change costs least when found before that
work starts. A search for defects in a natural-language spec rarely comes up empty, and every fix is
new text that can hold the next defect. The usual spec review therefore looks at one change, not at
the whole spec set again and again.

### Rules

- A **spec review** checks a spec set against the rules of `spec.md`, in the mode `diff` or in the
  mode `all`.
- In the mode `diff`, a spec review reports each defect that a change to the spec set introduces.
  When the change contradicts unchanged text, the change introduces the defect.
- In the mode `diff`, a spec review does not report a defect that existed before the change.
- In the mode `all`, a spec review reports each defect of the spec set.
- A spec review reports a defect with the file, the words and the violated rule.
- Every change to a spec set SHOULD undergo a spec review in the mode `diff`.
  *Why:* The author of a change reads the intended meaning into the words and overlooks the gaps.
- Whoever requests a spec review names the mode. When the request names no mode, the agent asks for
  the mode and reviews nothing.

## Tools

- A tool mechanically checks rules 1, 8, 9 and 12 of `spec.md` and reports each violation.
- Except for a requirement on a spec, a tool lists each requirement that no test and no code
  construct covers.
- For a given requirement, a tool shows each test and each code construct that covers the
  requirement.
- A skill, which is a file of instructions the agent loads when needed, guides the agent through a
  spec review.
