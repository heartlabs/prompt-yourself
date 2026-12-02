# Spec of specs

How to write a specification: what one is for, which words carry obligation, and the style its
rules obey. This file holds no project-specific content, so it applies to any project, and to
itself.

## What a spec is

- A spec is the single source of truth for the requirements and expectations of the project.
- A spec states what is true when the work is done, never how to build it.
- A spec records each decision the human took, and the reason for it, so the decision can be
  looked up later.
- The agent edits a spec only for a change the human explicitly requested. A spec does not record
  a decision the human is indifferent to. Signal: the agent proposed A, B and C with a suggestion,
  and the human answered "OK".
- Anything a spec does not state is not a requirement, and the agent MAY change it at will. The
  agent SHOULD report, in the same turn, a change that alters behaviour. Unreported, the human finds
  the change in the work instead of in the spec.
- A spec SHOULD NOT contain historical information that is not relevant to the current state. Once a
  requirement becomes irrelevant the agent removes it without a trace.

The spec is the contract the agent works against. The spec is also where the human returns when
the human needs to know what the human decided. Both purposes rest on one property: the spec is
complete about obligations and silent about everything else.

## Conventions

Five keywords. Four come from BCP 14 (RFC 2119 and RFC 8174) with their standard meanings; the
fifth departs from them. A keyword carries its meaning only in capitals, and lowercase carries
none.

- `MUST` — a requirement the system enforces.
- `MUST NOT` — a prohibition the system enforces: the agent cannot work around it.
- `SHOULD` — a requirement nothing enforces.
- `SHOULD NOT` — a prohibition nothing enforces, and as binding as a `MUST NOT`. The agent can
  break one only with the human's permission, never on its own.
- `MAY` — a permission.

`SHOULD NOT` departs from BCP 14, which licenses deviation at the agent's discretion. Here it does
the reverse: the agent holds no discretion, the human holds the exception. `REQUIRED`, `SHALL` and
`OPTIONAL` are not used.

The test for `MUST` and `MUST NOT`: the system refuses the action, or refuses the next transition.
A rule a check would catch, but that the agent could work around, is a `SHOULD` or `SHOULD NOT`
until the system refuses on it.

A spec uses a keyword sparingly: a rule needs one only where the obligation has a level, and most
normative text needs none.

## Vocabulary

- Every load-bearing noun has one definition, in one place: the glossary of the project.
- A term has one meaning in every spec, and no synonym stands in for it.
- A term used in a rule but missing from the glossary is a defect.

## Rules

Twenty-four rules, numbered so that a review can cite one. Rules 10 and 11 do not apply on a
`*Why:*` line or inside a `Context` or `About` section.

### Requirement files

#### Obligation

1. `MAY` states a permission, and nothing else: never a capability, never a suggestion.
2. `MUST` states a requirement the system enforces.
3. `MUST NOT` states a prohibition the system enforces.
4. The sentence after a `SHOULD` states the consequence of skipping that behaviour.

#### Sentences

5. A constraint is not a permission: "at most one open request per client", never "is allowed up
   to one".
6. No escape clause: *if necessary*, *where possible*, *as appropriate*, *if practicable*,
   *ideally*, *try to*, *prefer*.
7. One rule per sentence.
8. No sentence over 25 words.
9. Active voice, with the acting subject named: "the server closes the socket", not "the socket
   is closed".
10. No pronoun for a load-bearing noun: repeat the noun. A demonstrative, an expletive or a
    possessive whose referent is not load-bearing MAY stay.
11. The condition comes first, the action second.

#### Structure

12. A rule lives in one place. A rule repeated in two sections is a defect.
13. Every event the spec covers states its outcome: accepted, ignored or rejected. Silence about
    one is a defect.
14. A reason is one line, labelled `*Why:*`, placed after the rule it explains, and never
    load-bearing.
15. No implementation noun in a rule: no framework name, no function name, no table name.
16. Bold only for a defined term, a label and `*Why:*`. Present tense only, and no history.
17. A section headed `Context` holds why the thing exists, and no requirement. A section headed
    `About` holds how to read the file. A keyword, an artifact path and a transition arrow do not
    appear inside either.
18. A requirement file holds requirements, `Context`, `About` and `Rules` sections, `*Why:*`
    lines and pointer lines. A section headed `Rules` holds the requirements of the heading above
    it, one to a line. A pointer line is one line reading `*See also:* [Title](./file.md)` and nothing else,
    where `Title` is the title of the linked file. It states no rule. No link appears in a
    requirement file outside a pointer line.

#### Vocabulary

19. Every load-bearing term is defined once, in the glossary.
20. A spec that uses a term in another sense is a defect.
21. A new load-bearing term is added in the same edit that introduces it.

### Reference files

22. A reference file holds reference entries and one `About` section, and no requirement and no
    `Context` section.

### Every spec file, requirement or reference

23. Every file of a spec set is reachable from the set's index by relative links. A link to a
    file that does not exist is a defect.
24. A spec set has three reference files and no more. The index is what a reader reads first: it
    says what the set is for and where each part begins. The lexicon defines the terms. The
    inventory says what the project's artifacts are, where each one lives, how many there are, and
    how long each one lasts. A spec file carries no iteration id and no archive. Every other spec
    file is a requirement file.

## Conflicting rules

Each fact has one home in the spec set, and one file owns it.

A fact stated in two files, or two rules that read as contradicting each other, is a defect. It is
fixed in the same edit that finds it; nothing here says which of the two is right. When the fix
needs a decision the agent cannot take, the agent SHOULD stop and ask the human. Deciding alone
would decide on the human's behalf.

## Reviewing a spec

A spec is ready to hand over only when it passes all of the below:

- Conventions — a lowercase obligation word.
- rule 8 — a sentence over 25 words.
- rule 12 — a rule stated in two places.
- rule 13 — an event without a stated outcome.
- rule 17 — a keyword, an artifact path or a transition inside a `Context` or `About` section.
- rule 17 — a requirement inside an `About` section: that section says how to read the file.
- rule 17 — a paragraph outside a `Context` section with no actor and no obligation.
- rule 23 — a dead link, or a file the index cannot reach.
- rule 24 — reference material in any file other than one of the three reference files.
- rule 18 — a link outside a pointer line in a requirement file.
- rule 18 — a pointer line that is not exactly `*See also:* [Title](./file.md)`, or a pointer whose
  label is not the linked file's title.
- rule 22 — a keyword or a `Context` section in a reference file. Rule 17 checks the same ground
  from the other side, so a requirement inside a reference file is caught twice.
- Vocabulary — a term without a glossary entry.

Every item above is a `SHOULD NOT` until the system refuses a transition on it.
