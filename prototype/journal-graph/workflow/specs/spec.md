# Spec of specs

## About
How to write a specification: what one is for, which words carry obligation, and the style its
rules obey. This file holds no project-specific content, so it applies to any project that borrows
its definition, and to itself.

## Context
In agentic coding the human needs to unambiguously tell the agent what they care about and what they want to achieve exactly. At the same time they want the agent to make most decisions on its own, and to be as useful as possible.

Common failure modes are
- Agent misunderstanding the human.
- Agent overeagerly implementing more than being asked for.
- Agent interpreting its own unreviewed past decisions as current hard requirements.
- Agent forgetting about previous requirements and introducing a regression.
- Human forgetting about their past decisions or requirements.

When the specification of a project is just agent-generated code, tests and code comments, drift is inevitable. Writing a spec naively, without a process and without structure, also makes it hard to keep the spec complete, relevant and maintainable.

This format lets both agent and human find, maintain and define requirements. It aims at the right balance between under- and overspecifying: specifying the *right* things becomes easy. The spec set is complete about obligations and silent about everything else.

## What a spec is

- A spec set is the complete and single source of truth for the requirements and expectations of the current state of the project.
- A spec states what is true when the work is done, never how to build what the spec describes.
- A spec records each decision the human took and its reason, so a later reader can look it up.
- The agent edits a spec only for a change the human explicitly requested, or for a defect fix that
  leaves the meaning unchanged. A spec does not record
  a decision the human is indifferent to. 
  *Why:* Common failure mode: the agent proposed A, B and C with a suggestion,
  and the human answered "OK". That approves one possibility, not the only one. Locking in this unimportant decision in the spec may block the right path forward in the future.
- Anything a spec does not state is not a requirement, and the agent MAY change it at will. The
  agent SHOULD report, in the same turn, a change that alters behaviour.
  *Why:* Unreported, the human finds the change in the work instead of in the spec.
- A spec SHOULD NOT contain historical information that is not relevant to the current state. Once a
  requirement becomes irrelevant the agent deletes it without a trace.
  *Why:* history in a spec reads as a current requirement.

## Conventions

### About
Five keywords, borrowed from BCP 14 (RFC 2119 and RFC 8174). This file redefines all five by what
enforces them rather than by the strength of the obligation.

Note: `SHOULD` and `SHOULD NOT` depart furthest from BCP 14, which licenses deviation at the agent's
discretion. Here they do the reverse: the agent holds no discretion, the human holds the exception. `REQUIRED`, `SHALL` and
`OPTIONAL` are not used.

### Keywords
A keyword carries its meaning only in capitals, and lowercase carries none. A spec uses a keyword sparingly: a rule needs one only where the obligation has a level, and most normative text needs none.

- `MUST` — a requirement the system enforces on the agent, or an obligation on the system itself.
- `MUST NOT` — a prohibition the system enforces on the agent, or a prohibition on the system
  itself. The agent cannot work around one.
- `SHOULD` — a requirement nothing enforces, and as binding as a `MUST`. The agent MAY break one only
  with the human's permission.
- `SHOULD NOT` — a prohibition nothing enforces, and as binding as a `MUST NOT`. The agent MAY
  break one only with the human's permission.
- `MAY` — a permission, and nothing else: never a capability, never a suggestion.

The test for a `MUST` or `MUST NOT` on the agent: the system refuses the action, or refuses the next transition.
A rule a check catches, but that the addressee can work around, is a `SHOULD` or `SHOULD NOT`
until the system refuses on it.

In an agentic system, the harness enforces `MUST` and `MUST NOT`, while `SHOULD` and `SHOULD NOT` live on prompt level.

## Rules

The following rules may be cited with their numbers later on. The rules are split in different sections. Each section details implicitly or explicitly where the rules apply.

### General

1. Every file of a spec set is transitively reachable from its README.md by relative links. A link
   to a file that does not exist is a defect.
2. A spec set has two reference files and no more.
  - README.md is what a reader reads first: it
   says what the set is for and where each part begins.
  - glossary.md defines the terms.

   Every other spec is a requirement file by definition.
3. Every load-bearing term is defined once, in the glossary. A new load-bearing term is added to the glossary in the same edit that introduces it.
  *Why:* A single ubiquitous language keeps the spec disciplined and makes each term easy to look up.
4. A spec that uses a term in another sense is a defect. No synonym stands in for a term.
5. A verb or an adjective names an action or a property of a load-bearing term. The spec defines it
   in the file whose rules use it, at its first mention. A trivial meaning needs no separate
   sentence: the first mention is the definition. No synonym may exist for the same action or
   property, and one word may not carry two meanings.
  *Why:* For example, "deleting" a file and "removing" a file read as two different actions, where
  file is a load-bearing term. The spec becomes ambiguous. The same holds for
  adjectives: a "blank" file or an "empty" file.
6. When a defect fix leaves the meaning of the spec unchanged, the agent fixes the defect in the same
   edit that found it. When the fix changes the meaning, the agent stops and asks the human. In
   either case the agent reports the defect to the human.

### Reference files

7. A reference file guides the reader through the spec by giving a high-level introduction and linking to other specs. The glossary additionally introduces common terminology. A reference file states no requirement.

### Requirement files

#### About

In a requirement file there are requirement sections and non-requirement sections.

Each group below says which sections its rules bind.

#### Both section kinds

These rules bind both requirement- and non-requirement sections:

8. A non-requirement section is one of:
  - a section headed `Context`
  - a section headed `About`
  - or a `*Why:*` line

  Any other section is a requirement section by definition.

  A non-requirement section MAY occur nested within a requirement section.

  Every statement in a requirement section is binding. Vice versa, no statement in a non-requirement section may ever be formulated or interpreted as a rule or requirement.

9. No sentence over 25 words.
10. A requirement file may not link to another spec except via pointer lines. A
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
20. No implementation noun in a rule: no framework name, no function name, no table name. An
    interface name, such as the name of a tool, a command or a key, MAY appear.
21. Bold only for a defined term, a label and `*Why:*`.
22. Present tense only.
23. Every requirement SHOULD have a test in the codebase that names the requirement in a code
    comment.
    *Why:* A test per requirement, rather than per implementation detail, keeps the codebase from
    drifting from the spec. Such a test found later names what it tests.

#### Non-requirement sections

24. A why-line is one line, labelled `*Why:*`, placed after the rule it explains, and never
    load-bearing.
25. A section headed `Context` holds what the reader needs to know about the subject beyond the
    rules: the problem, the constraints, the reasons. A sentence there never states or implies a
    requirement.
26. A section headed `About` holds how to read the file or the section, and states no requirement
    either.
