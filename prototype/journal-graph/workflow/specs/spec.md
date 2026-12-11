# Spec of specs

## About
How to write a specification: what one is for, which words carry obligation, and the style its
rules obey. This file holds no project-specific content, so it applies to any project that decides to borrow its definition, and to
itself.

## Context
In agentic coding the human needs to unambiguously tell the agent what they care about and what they want to achieve exactly. At the same time they want the agent to make most decisions on its own, and to be as useful as possible.

Common failure modes are
- Agent misunderstanding the human
- Agent overeagerly implementing more than being asked for
- Agent interpreting its own unreviewed past decisions as current hard requirements
- Agent forgetting about previous requirements and introducing a regression
- Human forgetting about their past decisions or requirements

When the specification of a project is just agent generated code, tests and code comments, drift is inevitable. Also writing a spec naively, without a process and without structure, makes it hard to keep the spec complete, relevant and maintainable. 

This format aims to introduce a spec format where both agent and human can easily find, maintain and define requirements. It aims at the right balance between under- and overspecifying: specifying the **right** things becomes easy. The spec is complete about obligations and silent about everything else.

## What a spec is

- A spec is the complete and single source of truth for the requirements and expectations of the current state of the project.
- A spec states what is true when the work is done, never how to build what the spec describes.
- A spec records each decision the human took, and the reason for it, so the decision can be
  looked up later.
- The agent edits a spec only for a change the human explicitly requested. A spec does not record
  a decision the human is indifferent to. 
  **Why:** Common failure mode: the agent proposed A, B and C with a suggestion,
  and the human answered "OK". That approves one possibility, not the only one. Locking in this unimportant decision in the spec may block the right path forward in the future.
- Anything a spec does not state is not a requirement, and the agent MAY change it at will. The
  agent SHOULD report, in the same turn, a change that alters behaviour. 
  **Why:** Unreported, the human finds
  the change in the work instead of in the spec.
- A spec SHOULD NOT contain historical information that is not relevant to the current state. Once a
  requirement becomes irrelevant the agent removes it without a trace.

## Conventions

### About
Five keywords. Four come from BCP 14 (RFC 2119 and RFC 8174) with their standard meanings; the
fifth departs from them. 

Note: `SHOULD NOT` departs from BCP 14, which licenses deviation at the agent's discretion. Here it does
the reverse: the agent holds no discretion, the human holds the exception. `REQUIRED`, `SHALL` and
`OPTIONAL` are not used.

### Keywords
A keyword carries its meaning only in capitals, and lowercase carries none. A spec uses a keyword sparingly: a rule needs one only where the obligation has a level, and most normative text needs none.

- `MUST` — a requirement the system enforces.
- `MUST NOT` — a prohibition the system enforces: the agent cannot work around it.
- `SHOULD` — a requirement nothing enforces.
- `SHOULD NOT` — a prohibition nothing enforces, and as binding as a `MUST NOT`. The agent can
  break one only with the human's permission.
- `MAY` — a permission, and nothing else: never a capability, never a suggestion.

The test for `MUST` and `MUST NOT`: the system refuses the action, or refuses the next transition.
A rule a check would catch, but that the addressee could work around, is a `SHOULD` or `SHOULD NOT`
until the system refuses on it.

In an agentic system, `MUST` and `MUST NOT` would be enforced by the harness, while `SHOULD` or `SHOULD NOT` would live on prompt level.

## Rules

The following rules may be cited with their numbers later on. The rules are split in different sections. Each section details implicitly or explicitly where the rules apply.

### General

1. Every file of a spec set is transitively reachable from its README.md by relative links. A link to a file
   that does not exist is a defect.
2. A spec set has three reference files and no more.
  - README.md is what a reader reads first: it
   says what the set is for and where each part begins.
  - glossary.md defines the terms.
  - artifacts.md says what the project's artifacts are, where each one lives, how many there are, and
   how long each one lasts.

   Every other spec file is a requirement file by definition.
3. Every load-bearing term is defined once, in the glossary. A new load-bearing term is added to the glossary in the same edit that introduces it.
**Why:** This helps both defining a ubiquous language ensuring we keep discipline about it and makes it easy to look up the precise meaning of a term.
4. A spec that uses a term in another sense is a defect. No synonym stands in for a term.
5. Verbs and adjectives used with such terms are defined in the spec file that defines the term in detail. If the verb are adjective's definition is trivial, the first mention of it counts as definition. However no synonyms may exist for the same action or property and the same word may not be used for different meanings.
**Why:** If for example the spec mentions "deleting" a file and "removing" a file, where file is a load-bearing term in the glossary, it reads as if they might be two different things and the spec becomes ambiguous. The same with adjectives, e.g. a "blank" file or an "empty" file. 
6. The agent fixes a defect in the spec in the same edit that found it.  The
   agent stops and asks when the fix needs a decision the agent cannot take. In any case the agent reports the fix to the human.

### Reference files

7. A reference file guides the reader through the spec by giving a high-level introduction and linking to other spec files. The glossary additionally introduces common terminology. A reference file states no requirement.

### Requirement files

#### About

In an requirement file there are requirement sections and non-requirement sections.

Each group below says which sections its rules bind.

#### Both section kinds

These rules bind both requirement- and non-requirement sections:

8. A non-requirement section can be one of:
  - a section headed `Context`
  - a section headed `About`
  - or a `*Why:*` line

  Any other section is a requirement section by definition.

  A non-requirement section can occur nested within a requirement section.

  Every statement in a requirement section is binding. Vice versa, no statement in a non-requirement section may ever be formulated or interpreted as a rule or requirement.

9. No sentence over 25 words.
10. A requirement file may not link to another spec file except via pointer lines. A
   pointer line is one line reading `*See also:* [Title](./file.md)` and nothing else,
   where `Title` is the title of the linked file.

#### Requirement sections

11. A `SHOULD` carries a reason: the sentence after it, or its `*Why:*` line, states why the
    requirement matters or what skipping it costs.
12. A constraint is not a permission: "at most one open request per client", never "is allowed up
    to one".
13. No escape clause: *if necessary*, *where possible*, *as appropriate*, *if practicable*,
    *ideally*, *try to*, *prefer*.
14. One rule per sentence.
15. Active voice, with the acting subject named: "the server closes the socket", not "the socket
    is closed".
16. No pronoun whose noun is outside the sentence: repeat the noun. A demonstrative, an expletive
    or a possessive whose noun is in the same sentence MAY stay.
17. The condition comes first, the action second.
18. A fact has one home in the spec set, and one file owns it. A fact stated twice, in one file or
    across two, is a defect. Two rules that contradict each other are a defect. 
19. Every event the spec covers states its outcome: accepted, ignored or rejected. Silence about
    one is a defect.
20. No implementation noun in a rule: no framework name, no function name, no table name.
21. Bold only for a defined term, a label and `*Why:*`. Present tense only.
22. Every requirement SHOULD have a test in the codebase that names the requirement in a code
    comment.
    *Why:* A test per requirement, rather than per implementation detail, keeps the codebase from
    drifting from the spec. Such a test found later names what it tests.

#### Non-requirement sections

23. A why-line is one line, labelled `*Why:*`, placed after the rule it explains, and never
    load-bearing.
24. A section headed `Context` holds what the reader needs to know about the subject beyond the
    rules: the problem, the constraints, the reasons. A sentence there never states or implies a
    requirement.
25. A section headed `About` holds how to read the file or the section, and states no requirement
    either.
