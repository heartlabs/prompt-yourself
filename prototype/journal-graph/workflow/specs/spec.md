# Spec of specs

How to write a specification: what one is for, which words carry obligation, and the style its
rules obey. This file holds no project-specific content, so it applies to any project, and to
itself.

## What a spec is

- A spec is the single source of truth for the requirements and expectations of the project.
- A spec states what is true when the work is done, never how to build it.
- A spec records each decision the human took, and the reason for it, so the decision can be
  looked up later.
- The agent edits a spec only for a change the human explicitly requested. A spec does not record a
  decision the human was indifferent to. Signal: the agent proposed A, B and C with a suggestion,
  and the human answered "OK".
- Anything a spec does not state is not a requirement, and the agent MAY change it at will. The
  agent MUST report, in the same turn, a change that alters behaviour.
- A spec MUST NOT contain historical information that is not relevant to the current state. Once a requirement becomes irrelevant it is removed without a trace.

The spec is the contract the agent works against, and the place the human returns to when they
need to know what was decided. Both purposes rest on one property: the spec is complete about
obligations and silent about everything else.

## Conventions

Four keywords, taken from BCP 14 (RFC 2119 and RFC 8174), used with their standard meanings.
They carry that meaning only in capitals. Lowercase carries no obligation and appears in no rule.

- `MUST` — an absolute requirement.
- `MUST NOT` — an absolute prohibition.
- `SHOULD` — a behaviour nothing enforces.
- `MAY` — a permission.

This spec never uses `SHOULD NOT`, `REQUIRED`, `SHALL` or `OPTIONAL`. This spec uses a keyword
sparingly: a rule needs one only where the obligation has a level, and most normative text needs
none.

## Vocabulary

- Every load-bearing noun has one definition, in one place: the glossary of the project.
- A term has one meaning in every spec, and no synonym stands in for it.
- A term used in a rule but missing from the glossary is a defect.

## Style

Sixteen rules, numbered so that a review can cite one. They apply to every spec of the project.

**Obligation**

1. `MAY` states a permission, and nothing else: never a capability, never a suggestion.
2. `MUST` states a requirement the system enforces, or one the work cannot be done without.
3. `MUST NOT` states a prohibition.
4. The sentence after a `SHOULD` states the consequence of skipping that behaviour.

**Sentences**

5. A constraint is not a permission: "at most one open request per client", never "is allowed up
   to one".
6. No escape clause: *if necessary*, *where possible*, *as appropriate*, *if practicable*,
   *ideally*, *try to*, *prefer*.
7. One rule per sentence.
8. No sentence over 25 words.
9. Active voice, with the acting subject named: "the server closes the socket", not "the socket
   is closed".
10. No pronoun for anything load-bearing; repeat the noun instead.
11. The condition comes first, the action second.

**Structure**

12. A rule lives in one place. A rule repeated in two sections is a defect.
13. Every event the spec covers states its outcome: accepted, ignored or rejected. Silence about
    one is a defect.
14. A reason is one line, labelled `*Why:*`, placed after the rule it explains, and never
    load-bearing.
15. No implementation noun in a rule: no framework name, no function name, no table name.
16. Bold only for a defined term, a label and `*Why:*`. Present tense only, and no history.

## Conflicting rules

Each fact has one home in the spec set, and one file owns it.

A fact stated in two files, or two rules that read as contradicting each other, is a defect. It is
fixed in the same edit that finds it; nothing here says which of the two is right. When the fix
needs a decision the agent cannot take, the agent MUST stop and ask the human.

## Reviewing a spec

A spec is ready to hand over only when it passes all of the below:

- Conventions — a lowercase obligation word.
- rule 8 — a sentence over 25 words.
- rule 12 — a rule stated in two places.
- rule 13 — an event without a stated outcome.
- Vocabulary — a term without a glossary entry.
