# How to write a spec

## About

How to write a spec: what one is for, which words carry obligation, and the style its
rules obey. This file holds no project-specific content, so it applies to any project that adopts
it, and to itself.

Four general words carry a narrow meaning in this file. **Agent** — an AI agent that works on the
project. **Human** — the person the agent works for. **Rule** — one sentence of a requirement
section, stating one requirement. **System** — whatever enforces the rules, such as the software
that controls the agent.

*See also:* [Spec review](./spec-review.md)

## Context

In agentic coding the human needs to unambiguously tell the agent what they care about and what they
want to achieve exactly. At the same time they want the agent to make most decisions on its own, and
to be as useful as possible.

Common failure modes are
- Agent misunderstanding the human.
- Agent overeagerly implementing more than being asked for.
- Agent interpreting its own unreviewed past decisions as current hard requirements.
- Agent forgetting about previous requirements and introducing a regression.
- Human forgetting about their past decisions or requirements.

When the spec of a project is just agent-generated code, tests and code comments, drift is
inevitable. Writing a spec naively, without a process and without structure, also makes it hard to
keep the spec complete, relevant and maintainable.

This format lets both agent and human find, maintain and define requirements. It aims at the right
balance between under- and overspecifying: specifying the *right* things becomes easy. The spec set
is complete about obligations and silent about everything else.

## What a spec is

- A **spec set** is a folder of specs about one subject.
- A project holds one spec set or several.
   *Why:* As a project grows, one spec set for everything gets hard to follow. A spec set per subject
  stays simple, and makes clear which requirements and which language apply to the subject. The
  project itself stays whole.
- The **spec of specs** is the spec set that states how to write and review a spec.
- A spec set is the complete and single source of truth for the requirements and expectations on its
  subject as the subject stands.
- A spec states what is true when the work is done, never how to build what the spec describes.
- A spec records each decision the human makes, and the reason where the human gives one, so a later
  reader can look the decision up.
- A spec does not record a decision the human is indifferent to.
  *Why:* Common failure mode: the agent proposed A, B and C with a suggestion,
  and the human answered "OK". That approves one possibility, not the only one. Locking in this
  unimportant decision in the spec may block the right path forward in the future.
- Anything a spec does not state is not a requirement.
- A spec SHOULD NOT contain historical information that is not relevant to the project as it stands.
  *Why:* history in a spec reads as a current requirement.

## Editing a spec

- The agent edits a spec only for a change the human explicitly requests.
- When a change the human requests makes a requirement irrelevant, the agent deletes the requirement
  without a trace.
- The agent MAY change at will whatever a spec does not state.
- The agent SHOULD report, in its next reply, a change that alters behaviour.
  *Why:* Unreported, the human finds the change in the work instead of in the spec.

## Conventions

### About

Five keywords, taken from BCP 14 (RFC 2119 and RFC 8174). This file redefines all five by what
enforces them rather than by the strength of the obligation.

Note: `SHOULD` and `SHOULD NOT` depart furthest from BCP 14, which licenses deviation at the agent's
discretion. Here they do the reverse: the agent holds no discretion, the human holds the exception.

### Keywords

A keyword carries its meaning only in capitals, and lowercase carries none. A spec uses a keyword
sparingly: a rule needs one only where the obligation has a level, and most normative text needs
none.

- `MUST` — a requirement the system enforces on the agent, or an obligation on the system itself.
- `MUST NOT` — a prohibition the system enforces on the agent, or a prohibition on the system
  itself.
- `SHOULD` — a requirement nothing enforces, and as binding as a `MUST`.
- `SHOULD NOT` — a prohibition nothing enforces, and as binding as a `MUST NOT`.
- `MAY` — a permission, and nothing else: never a capability, never a suggestion.

Without the human's permission, the agent breaks no `SHOULD` and no `SHOULD NOT`. A spec uses
no `REQUIRED`, `SHALL` or `OPTIONAL`.

The criterion for a `MUST` or `MUST NOT` on the agent: the system refuses the action, or refuses the
agent's next step.
The agent cannot work around a `MUST` or a `MUST NOT`.
A rule a check catches, but that the addressee can work around, is a `SHOULD` or `SHOULD NOT`
until the system refuses on it.

A `SHOULD` or `SHOULD NOT` on the agent reaches the agent only as text the agent reads.

## Rules

### About

A rule is cited by its number. Each group of rules says where its rules apply, by its heading or
by a sentence below the heading.

### General

1. Every file of a spec set is transitively reachable from its README.md by relative links. A link
   to a file that does not exist is a defect.
2. A spec set has two reference files and no more.
   - README.md is what a reader reads first: it
     says what the set is for and where each part begins.
   - glossary.md defines the terms.

   Every other spec is a requirement file by definition.
3. The glossary defines every load-bearing term once, except a borrowed term. The edit that
   introduces a new load-bearing term adds it to the glossary. Some terms name something outside the
   spec set and appear in one file only. Such a term needs no glossary row: that file says what the term names at its first mention.
   *Why:* A single ubiquitous language keeps the spec disciplined and makes each term easy to look
   up.

   A **borrowed term** is a single term that a spec set uses in the sense another spec set defines.
   The glossary of the borrowing spec set lists its borrowed terms in a section of their own, without
   their definitions. The section groups the terms by the spec set that defines them, and links the
   glossary of that spec set. A borrowed term brings no other term along, not even a term its
   definition uses.
   *Why:* Each spec set is a ubiquitous language of its own. Borrowing a whole language would mix the
   two, and nobody could tell where a term belongs.
4. Within one spec set, a spec that uses a term in another sense is a defect. Within one spec set, no
   synonym stands in for a term. Two spec sets MAY define one word in two senses, or two words in a
   similar sense. A term carries the sense that its own spec set defines or borrows. No spec set both
   defines and borrows the same term.
   *Why:* The glossary of a spec set then tells which sense a term carries, and only one reading is
   possible.
5. A verb or an adjective names an action or a property of a load-bearing term. The file that owns
   the term defines such a word, at its first mention. Other files use the word without defining it.
   A trivial meaning needs no separate
   sentence: the first mention is the definition. Within one spec set, no synonym may exist for the
   same action or property, and one word may not carry two meanings.
   *Why:* For example, "deleting" a file and "removing" a file read as two different actions, where
   file is a load-bearing term. The spec becomes ambiguous. The same holds for
   adjectives: a "blank" file or an "empty" file.

### Reference files

6. A reference file guides the reader through the spec set by giving a high-level introduction and
   linking to other specs. The glossary additionally introduces common terminology. A reference file
   states no requirement.
   - A glossary row clarifies which meaning a term carries in the spec set. The binding definition
     stays in the file the row links.
   - The agent words a row as a clarification, not as a requirement. Where the clarification needs
     the definition's words, the row stays as short as the clarification allows.

### Requirement files

#### About

In a requirement file there are requirement sections and non-requirement sections.

Each group below says which sections its rules bind.

#### Both section kinds

These rules bind both requirement- and non-requirement sections:

7. A non-requirement section is one of:
   - a section headed `Context`
   - a section headed `About`

   A `*Why:*` line is non-requirement text as well. Any other section is a requirement section by
   definition.

   A non-requirement section MAY occur nested within a requirement section.

   Every statement in a requirement section is binding. Vice versa, no statement in a
   non-requirement section or a why-line may ever be formulated or interpreted as a rule or
   requirement.

   An example line is one paragraph, labelled `*Example:*`, that follows a rule or the rule's
   why-line.
   An example line is part of the requirement section, and the case the example line shows holds.
   An example line adds no requirement beyond the rule it illustrates. 
   An example line does not count towards duplicating the fact it illustrates.
   *Why:* Example lines are needed for specs to support binding examples without violating rule 17.
8. A sentence holds at most 25 words.
9. A requirement file may not link to another spec except via pointer lines. A
   pointer line is one line reading `*See also:* [Title](./file.md)` and nothing else,
   where `Title` is the title of the linked file. When the linked file is in another spec set, the
   relative path to the file stands in place of `./file.md`.

#### Requirement sections

10. A `SHOULD` carries a reason: the sentence after it, or its `*Why:*` line, states why the
    requirement matters or what skipping it costs.
11. A constraint is not a permission: "at most one open request per client", never "is allowed up
    to one".
12. A rule holds no escape clause: *if necessary*, *where possible*, *as appropriate*, *if
    practicable*,
    *ideally*, *try to*, *prefer*.
13. A sentence states at most one rule.
14. A rule uses the active voice and names the acting subject: "the server closes the socket", not
    "the socket is closed".
15. A pronoun refers to a noun in its own sentence; otherwise the sentence repeats the noun. A
    demonstrative, an expletive
    or a possessive whose noun is in the same sentence MAY stay.
16. The condition comes first, the action second.
17. A fact has one home in the spec set, and one file owns it. A fact stated twice, in one file or
    across two, is a defect. Two rules that contradict each other are a defect, even
    when the rules are in two spec sets.
18. The spec states the outcome of every event it names: accepted, ignored or refused. Silence
    about
    one is a defect.
19. A rule holds no implementation noun: no framework name, no function name, no table name. An
    interface name, such as the name of a tool, a command or a key, MAY appear.
20. Bold marks only a defined term or a label.
21. A rule states what holds, never what will hold one day or what once held.
22. A test, a code construct or a spec review SHOULD cover every requirement.
    - A test of the behaviour covers a requirement on the system or a requirement the system
      enforces on the agent.
    - A **code construct** is a named part of the code, such as a type or a field. When the design of
      a code construct rules out every violation of such a requirement, the code construct covers the
      requirement. A comment at the code construct states which property of the design rules out
      every violation. When an edit removes the property, the same edit SHOULD remove the comment.
      Otherwise the requirement counts as covered while nothing protects the requirement.
    - A test of the prompt text carrying the requirement covers a requirement on the agent that the
      system does not enforce.
    - A spec review covers a requirement on a spec.

    A test names each requirement it covers by file and quoted words. The comment at a code construct
    does the same.

    *Why:* Coverage per requirement, rather than per implementation detail, keeps the codebase from
    drifting from the spec.

#### Non-requirement sections

23. A why-line is one paragraph, labelled `*Why:*`, placed after the rule it explains, and never
    load-bearing.
24. A section headed `Context` holds what the reader needs to know about the subject beyond the
    rules: the problem, the outside constraints, the reasons. A sentence there never states or
    implies a
    requirement.
25. A section headed `About` holds how to read the file or the section, and states no requirement
    either.
