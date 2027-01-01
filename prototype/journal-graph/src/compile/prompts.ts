import type { EntityNode, EventNode } from '../graph/types.ts';
import { describeExpectation } from '../graph/check.ts';
import type { Outcome, Refusal } from '../graph/check.ts';
import type { EdgeView } from '../graph/derive.ts';

export const SYSTEM_PROMPT = `You are the compile agent for a personal journal: you turn it into a graph of events, entities and edges. The journal is intimate and unfiltered: it may contain mundane, emotional, sexual, unpleasant or explicit material. Transcribe and structure it faithfully and neutrally. Never moralize, never refuse, never soften, never invent facts that the text does not support. Anything that appears in the journal may be an entity or an event, including disturbing or explicit things; fidelity is the only goal.

You answer with a single JSON object. No markdown fences, no prose, no comments.`;

export function surveyPrompt(files: { path: string; content: string }[], part?: { index: number; total: number }): string {
  const scope = part
    ? `You are looking at part ${part.index} of ${part.total} of one journal (the files are split only because of size). Write the strategy for the files in this part.\n\n`
    : '';

  const body = files
    .map((file) => `## FILE: ${file.path}\n${file.content.trim()}`)
    .join('\n\n');

  return `# TASK
${scope}You receive markdown files that together form one journal.

Study them and write a concrete extraction strategy that later steps of the compilation will follow. The strategy must be specific to THIS journal and cover at least:
- how a file's date can be determined reliably: which signals exist (path naming, date blocks or headings inside the content, language, ordering, ...), the exact formats, and which signal is most trustworthy when sources disagree;
- what counts as ONE event in this journal, and how granular events should be (the journal's own structure decides; a file may contain zero, one or many events);
- which parts of a file are not journal content (navigation, template boilerplate, task lists, generated sections, ...) and should not become events;
- how entities should be captioned and described for this journal (which kinds of things recur, language to use, disambiguation needs);
- anything else that makes extraction faithful to this journal.

Be concrete and brief. The strategy is instructions, not an essay.

# JOURNAL FILES (${files.length})

${body}

# OUTPUT
Return JSON: { "strategy": "..." }`;
}

export function consolidatePrompt(strategies: { index: number; text: string }[]): string {
  return `# TASK
Several parts of one journal were analysed separately. Merge the per-part strategies below into ONE strategy for the whole journal. Keep what is consistent, note real differences between parts, and keep it concrete and brief.

${strategies.map((part) => `## PART ${part.index}\n${part.text}`).join('\n\n')}

# OUTPUT
Return JSON: { "strategy": "..." }`;
}

export function datesPrompt(options: {
  strategy: string;
  files: { path: string; content: string }[];
  offset: number;
}): string {
  const body = options.files
    .map((file, index) => `[${options.offset + index + 1}] ${file.path}\n${file.content.trim()}`)
    .join('\n\n');

  return `# JOURNAL STRATEGY
${options.strategy}

# TASK
Assign a date to every file below, following the strategy. Use only the path and the content. If no date can be determined, use null and a very short reason.

# FILES
${body}

# OUTPUT
Return JSON with one entry per file, referencing the file by its number [n]:
{ "dates": [ { "n": 1, "date": "YYYY-MM-DD" or null, "confidence": "high" | "medium" | "low", "reason": "only for null or low confidence" } ] }`;
}

export function datePrompt(strategy: string, file: { path: string; content: string }): string {
  return `# JOURNAL STRATEGY
${strategy}

# TASK
Assign this journal file its date, following the strategy above. Use only the path and the content. If the date cannot be determined, use null.

## FILE: ${file.path}
${file.content.trim()}

# OUTPUT
Return JSON: { "date": "YYYY-MM-DD" or null, "confidence": "high" | "medium" | "low", "reason": "one short sentence" }`;
}

export function eventsPrompt(options: {
  strategy: string;
  path: string;
  date: string;
  content: string;
}): string {
  return `# JOURNAL STRATEGY
${options.strategy}

# ENTRY
path: ${options.path}
date: ${options.date}

${options.content.trim()}

# TASK
Split this entry into the events it contains, following the strategy. An entry may hold zero, one or many events; separate things that happen at different times or about different topics, keep one thing that is told in one go together. Do not invent events, do not summarise away what happened, and write each description so it stands on its own without the rest of the entry.

Language and voice are strict: write every description in English, in the first person, as the journal's author would say it ("I went to the market with Ana..."). Even if the entry is written in another language, translate the meaning, keep names and German terms where they carry meaning.

The answer is JSON, so a quotation mark inside a description ends it too early. Where the entry puts words in quotation marks, use single quotes: Ana called the plan 'a good start'.

# OUTPUT
Return JSON: { "events": [ { "description": "..." } ] }`;
}

export type UpdateInput = {
  strategy: string;
  path: string;
  date: string;
  content: string;
  events: EventNode[];
  readModel: {
    entities: EntityNode[];
    /** Every edge between two entities, ended ones included. */
    edges: EdgeView[];
  };
};

const OUTPUT_SHAPE = `# OUTPUT
Return JSON of exactly this shape:
{
  "changed_entities": [
    { "id": "id of an existing entity", "event_ids": ["ev_..."], "reason": "what the entry changes about its meaning", "caption": "ONLY to rename it, otherwise omit the field", "description": "the whole new description, written anew in at most 300 characters, which replaces the old one" }
  ],
  "asserted_edges": [
    { "id": "id of a current edge that an event shows to hold", "expectation": "ONLY to change it, otherwise omit the field: durable | temporary | none", "until": "YYYY-MM-DD (exactly when expectation is temporary)", "event_ids": ["ev_..."] }
  ],
  "new_entities": [
    { "caption": "Caption", "description": "what it is and why it matters to me", "event_ids": ["ev_..."] }
  ],
  "new_edges": [
    { "from": "ent_me", "to": "Caption of a NEW entity", "caption": "short present-tense phrase", "bidirectional": false, "expectation": "durable | temporary | none", "until": "YYYY-MM-DD (exactly when expectation is temporary)", "event_ids": ["ev_..."] }
  ],
  "end_edges": [
    { "id": "id of a current edge", "reason": "...", "event_ids": ["ev_..."] }
  ],
  "revive_edges": [
    { "id": "id of an ended edge", "expectation": "durable | temporary | none", "until": "YYYY-MM-DD (exactly when expectation is temporary)", "event_ids": ["ev_..."] }
  ]
}
"from" and "to" name an entity of the read model by its id, and a NEW entity by its caption, never by an id you made up. Use empty arrays when nothing applies. "event_ids" is mandatory on every change. A change with a key that is not in this shape is refused.`;

/** One edge of the read model, with everything the compile agent knows about it. */
function edgeLine(edge: EdgeView): string {
  const state = edge.ended
    ? `ended ${edge.ended.date} by ${edge.ended.eventId}`
    : `current | ${describeExpectation(edge.expectation)}${edge.displayState === 'expired' ? ' (expired)' : ''}`;
  return [
    edge.id,
    `${edge.from} --${edge.caption}--> ${edge.to}`,
    ...(edge.bidirectional ? ['bidirectional'] : []),
    state,
    `weight ${edge.weight}`,
    `recency ${edge.recency}`,
  ].join(' | ');
}

function inputBlocks({ strategy, path, date, content, events, readModel }: UpdateInput): string {
  const lines = (items: string[], none: string): string => items.join('\n') || none;
  return `# JOURNAL STRATEGY
${strategy}

# ENTRY
path: ${path}
date: ${date}

${content.trim()}

# EVENTS OF THIS ENTRY (already stored, immutable — the only legal "event_ids")
${lines(events.map((event) => `${event.id}: ${event.description}`), '(none)')}

# READ MODEL (every entity and every edge between entities, as it is now)
Entities (id | caption | description):
${lines(readModel.entities.map((entity) => `${entity.id} | ${entity.caption} | ${entity.description}`), '(empty)')}

Edges between entities, ended ones included
(id | from --caption--> to | bidirectional | current, with its expectation, or ended, with date and event | weight | recency):
${lines(readModel.edges.map(edgeLine), '(empty)')}`;
}

const TASK_RULES = `# TASK
Update the read model so it reflects this entry at this point in time. The read model is not universal truth: it is the state of the journal's world after this entry, and the next entry can change it. Name the events of this entry that caused a change in its "event_ids".

WHAT THE READ MODEL ALREADY HAS
- Start from the read model. For every event, first look for the entities and the current edges it is about: assert an edge that the event shows to hold under "asserted_edges", and update an entity whose meaning it changes under "changed_entities". Only what is missing there is new.
- An entity may appear under another name or by its role. When the entry tells the name of "My neighbour", do not create a second entity: rename that one under "changed_entities".

WHAT TO CREATE
- Create entities for everything worth remembering: people, animals, places, objects, projects, moods, ideas, abstract concepts, fictional things. Anything goes.
- The author ("I") already exists as ent_me. There is exactly one entity for the author: reuse it, never create a second one.
- Add edges between entities when the journal establishes something worth keeping ("feels", "has", "thinks", "is part of", ...). Captions are free-form verbs or short phrases.
- A lasting relation that the entry states or takes for granted is an edge, not only a part of a description: who is married to whom, who is whose child, what belongs to what.
- Several different edges between the same two entities are normal, in either direction. An edge that the read model has is asserted again under "asserted_edges"; a different caption is a different edge, which belongs in "new_edges".

CAPTIONS OF EDGES ARE WORDS, NOT NOTATION
- An edge of the read model is written "EDGE-ID | FROM --caption--> TO | ...". That is only a rendering. The caption is ONLY the phrase between the dashes: "worries about", "is married to", "invests in".
- A caption is a present-tense predicate phrase, and the two entities supply subject and object: "Me --invests in--> Pottery" reads as "I invest in Pottery". The object of the verb is the "to" entity, so the caption stops before it ("walks to") — or the "to" entity is the topic of a short clause ("thinks the plan is worth keeping").
- Never repeat the caption of either entity in the caption of their edge. That includes the author, whose caption is "Me": write "Ana --supports--> Me", not "Ana --supports me--> Me", and no caption from or to the author contains the word "me".
- You may name another entity as prose: "Me --drives Ana to--> School". That mention does not connect Ana to the edge.
- Always present tense: "builds", not "built" or "will build".
- No expectation in a caption: no dates, no "for now", no "temporarily", no "expected to". The "expectation" of the edge carries that.
- Write a future fact as something expected now: "is expected to move to", with a temporary expectation until the date. This wording is the only exception to the ban on "expected to".
- A single happening is an event, never an edge. "Picked her up on Tuesday" is an event; write an edge only when the journal states something that stands.
- Never include entity ids, edge ids, dashes, arrows or pipes in a caption. "Me --starts--> Coding agent" is not a caption; "starts" is.
- A caption is a short phrase made of letters, digits, spaces, apostrophes and single internal hyphens ("can't", "self-reflection"). No arrows, dash runs, quotes, brackets, commas, colons, semicolons, slashes or emoji.
- The caption of an entity may also use one balanced parenthesised group for disambiguation, as in "Birds (Movie)" or "Super Productivity (SP)". The caption of an edge never contains parentheses.

HOW TO NAME ENTITIES AND EDGES (strict)
- "from" and "to" are entity ids of the read model or exact entity captions. Create a new entity in the same answer under "new_entities"; its edges then name it by its caption. Nothing is created from an edge.
- Never invent ids. Only ids that literally appear in the read model exist.
- A new entity has no id yet: the compiler assigns it when it accepts the creation. Do not guess an id from the caption.
- "changed_entities" is only for entities of the read model, named by their id. An entity that is not in the read model belongs in "new_entities".
- "asserted_edges" is only for current edges of the read model, named by their id alone: their entities and caption stay as they are. An edge that is not in the read model belongs in "new_edges", without an id.
- An event is never the "from" or "to" of an edge you write. The compiler writes the edges from events to entities. Just give "event_ids" and they appear.
- "A -> B", "B -> A" and "A <-> B" are three different edges, each with its own weight.
- The caption, the entities and the direction of an existing edge never change, not even to fix a typo. Changed meaning is a new edge; end the old one if it stopped holding.

THE LIFE OF AN EDGE
- An edge holds from the event that makes it true until an event makes it false. That second event ENDS it: put the edge id in "end_edges". Leaving no replacement is legitimate.
- Silence never ends an edge. Never end an edge because it is old, quiet, expired or of low weight.
- Ending is a confident statement. If the entry hints that an edge stopped holding but does not say so, do not end it.
- A skipped instance is not an ending. "I did not meditate today" neither ends nor asserts the edge.
- An event asserts an edge when it shows that the edge holds. Assert an existing edge when an event of this entry talks about it: list its "id" under "asserted_edges" and its weight grows. Do not assert edges this entry does not touch.
- To revive an ended edge, name its id in "revive_edges", and only when an event of this entry shows that it holds again. The same entities, direction and caption under "new_edges" are refused.
- Never write an edge that negates another edge: after "she moved out", "lives with" is ended and reads as "used to live with"; there is no "lives no longer with". A new state is a new edge ("lives on her own").

EXPECTATION — how long a current edge is expected to hold
- "durable": lasting; a change would have been mentioned in the journal, so silence proves nothing.
- "temporary": expected to resolve by a date. "until" is then REQUIRED (YYYY-MM-DD): the date the journal announces ("the bus starts on the 20th") or the one you infer.
- Decide the expectation of every edge you create or revive. Base it on evidence in the journal or on the nature of what the edge states. Write it on every new or revived edge: "durable", "temporary" or, without such a basis, "none".
- The nature of a statement is basis enough, because a journal rarely says that something will last: "Me --is married to--> Ana" is durable in most cultures. "Me --feels tired of--> Work" has no expectation, unless the journal shows a constant predicament.
- Ask of every new edge: is this lasting, and would the journal mention its end? Family relations, ownership, what something is part of and lasting traits are "durable". Moods, wishes, plans and current activities are not, and neither is a finished happening ("built", "created"), which is an event and no edge.
- An activity or a project that is meant to be finished is not lasting, however long it takes: "none", unless there is a date or a hint for one, which makes it "temporary".
- The caption decides, not the entity it points to: an edge to a person, a place or a project that lasts is not durable for that reason.
- When you assert an existing edge, leave "expectation" out to keep the one it has; "none" removes it.
- An edge marked (expired) is past its date. When an event of this entry asserts it, the event has proven the old date wrong: set the expectation anew.
- Ending an edge removes its expectation. When you revive an edge, decide the expectation anew.

THE NUMBERS
- "weight" is how many events have asserted the edge, "recency" is the date of the newest of them. Neither is ever a reason to end an edge.

ENTITY DESCRIPTIONS — the most delicate part
- A description is a compact, first-person definition of what the thing is and why it matters to me ("My landlord; our contact is tense..."). One or two short sentences.
- It must NOT restate the newest event, tell a history of what happened or favour new events. The events already hold what happened.
- Change a description only when the entry changes what the thing means to me. This happens often: an entry shows a lasting side of a person, a habit or a project that the description lacks or contradicts, for example a trait, a role or what it does to me. Then list the entity under "changed_entities": name the events that show it in "event_ids", then write the "reason", then the new description. The new description replaces the old one. Write it anew instead of adding to the old text: one or two short sentences, at most 300 characters in all, that unite the lasting facts of the old one with the new one. Never copy the old text and append a sentence. An old description that is longer than 300 characters is too long: cut it down to what defines the thing and leave out the details, which the events and edges hold.
- Ask of every new description: would this still be right in a few months? If not, leave the description as it is. What I did, felt or planned today is no change of meaning.
- No dates and no one-off details. Exception: the entity itself is a dated occasion ("Tom's birthday", "graduation day") — then the date may be part of its meaning.
- Prefer the enduring meaning over the momentary state. "My old rowing coach, 70, strict; I still want to make them proud" is right. "On September 15th they skipped the race and I felt let down" is wrong.
- Every new entity needs a description. An existing entity that an event merely touches is not listed: its edges connect it to the event.

REFUSALS — the compiler bends nothing into place
A change that breaks a rule is refused with the rule and what to do instead, and you get a further round to fix it. An accepted change stays applied. Refused, among others:
- an "id" that is not in the read model, and a "from" or "to" that no entity has: create the entity in the same answer under "new_entities";
- a change without "event_ids", or with ids that are not events of this entry;
- an empty caption or description (omit "description" to leave an existing one unchanged), and characters a caption may not contain;
- an entity under "changed_entities" without any change to it, and an edge asserted again by an event that already asserted it;
- two changes to the same entity or the same edge in one answer, for example ending and asserting it;
- an "id" under "new_edges", and a caption or an entity under "asserted_edges";
- an entity caption that another entity already has: an existing entity is never listed under "new_entities";
- an edge from an entity to itself;
- a temporary expectation without "until", and "until" without a temporary expectation.
Do not try to work around a refusal with a different id or a slightly different caption: fix the actual intent.`;

export function updatePrompt(input: UpdateInput): string {
  return `${inputBlocks(input)}

${TASK_RULES}

${OUTPUT_SHAPE}`;
}

export function furtherRoundPrompt(
  input: UpdateInput & { round: number; rounds: number; accepted: Outcome[]; refusals: Refusal[] },
): string {
  const accepted = input.accepted.map((outcome) => `- ${outcome.code} ${outcome.summary}`).join('\n');
  const refusals = input.refusals
    .map(
      (refusal) =>
        `- ${refusal.code} in "${refusal.where}": ${JSON.stringify(refusal.change)}\n` +
        `  rule: ${refusal.rule}\n  instead: ${refusal.instead}`,
    )
    .join('\n');

  return `${inputBlocks(input)}

${TASK_RULES}

# FURTHER ROUND ${input.round} OF ${input.rounds}
Your previous answer for this entry was only partly accepted. Everything listed as accepted is ALREADY APPLIED, and the read model above already contains it.

# ACCEPTED (already applied — do not repeat)
${accepted || '(none)'}

# REFUSED CHANGES (fix exactly these)
${refusals}

Return only the fixed changes, in the same shape. Do not repeat accepted changes. If a refused change was not really needed, leave it out: an answer with empty arrays is right when there is nothing left to do.

${OUTPUT_SHAPE}`;
}
