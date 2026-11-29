export const SYSTEM_PROMPT = `You are the compilation engine for a personal journal. The journal is intimate and unfiltered: it may contain mundane, emotional, sexual, unpleasant or explicit material. Transcribe and structure it faithfully and neutrally. Never moralize, never refuse, never soften, never invent facts that the text does not support. Anything that appears in the journal may be an entity or an event, including disturbing or explicit things; fidelity is the only goal.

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

Study them and write a concrete extraction strategy that later steps of the compiler will follow. The strategy must be specific to THIS journal and cover at least:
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

Language and voice are strict: write every description in English, in the first person, as the journal's author would say it ("I went to the pool with Carmen..."). Even if the entry is written in another language, translate the meaning, keep names and German terms where they carry meaning.

# OUTPUT
Return JSON: { "events": [ { "description": "..." } ] }`;
}

type CatalogInput = {
  strategy: string;
  path: string;
  date: string;
  content: string;
  events: { id: string; description: string }[];
  catalog: {
    entities: { id: string; caption: string; description: string }[];
    edges: {
      id: string;
      from: string;
      to: string;
      caption: string;
      bidirectional: boolean;
      status: 'current' | 'ended';
      endedOn?: string;
      expectation?: 'durable' | 'temporary';
      expiry?: string;
      weight: number;
      recency?: string;
    }[];
  };
};

const OUTPUT_SHAPE = `# OUTPUT
Return JSON of exactly this shape:
{
  "entities": [
    { "id": "ONLY for an existing entity from the catalog — omit the field entirely for a new entity", "caption": "Caption", "description": "what it is and why it matters to me", "event_ids": ["ev_..."] }
  ],
  "edges": [
    { "id": "optional existing edge id", "from": "entity id", "to": "entity id", "caption": "...", "bidirectional": false, "expectation": "durable | temporary (omit when the journal declares nothing)", "expiry": "YYYY-MM-DD (required exactly when expectation is temporary)", "event_ids": ["ev_..."] }
  ],
  "end_edges": [
    { "id": "existing edge id from the catalog", "reason": "...", "event_ids": ["ev_..."] }
  ],
  "revive_edges": [
    { "id": "ended edge id from the catalog", "event_ids": ["ev_..."] }
  ]
}
Use empty arrays when nothing applies. "event_ids" is mandatory on every mutation. Keys that are not in this shape are ignored, so a misspelled key is work that vanishes.`;

function contextBlocks(options: CatalogInput): string {
  const entities = options.catalog.entities.length
    ? options.catalog.entities
        .map((entity) => `${entity.id} | ${entity.caption} | ${entity.description}`)
        .join('\n')
    : '(empty)';
  const edges = options.catalog.edges.length
    ? options.catalog.edges
        .map((edge) => {
          const status =
            edge.status === 'ended' ? `ended ${edge.endedOn ?? 'earlier'}` : 'current';
          const marker =
            edge.expectation === 'temporary'
              ? `temporary until ${edge.expiry}`
              : (edge.expectation ?? 'no expectation');
          return (
            `${edge.id} | ${edge.from} --${edge.caption}--> ${edge.to}` +
            `${edge.bidirectional ? ' | bidirectional' : ''} | ${status} | ${marker} | ` +
            `w${edge.weight} | last ${edge.recency ?? 'unknown'}`
          );
        })
        .join('\n')
    : '(empty)';
  const events = options.events.map((event) => `${event.id}: ${event.description}`).join('\n');

  return `# JOURNAL STRATEGY
${options.strategy}

# ENTRY
path: ${options.path}
date: ${options.date}

${options.content.trim()}

# EVENTS OF THIS ENTRY (already stored, immutable — the only legal "event_ids")
${events || '(none)'}

# CURRENT GRAPH CATALOG
Entities (id | caption | description):
${entities}

Relationships between entities, ended ones included
(id | from --caption--> to | bidirectional | status | expectation | w | last asserted):
${edges}`;
}

const TASK_RULES = `# TASK
Update the graph read model so it reflects this entry at this point in time. The graph is not universal truth: it is the state of the journal's world after this entry. Each mutation must be justified by one or more of today's events in "event_ids".

WHAT TO CREATE
- Create entities for everything worth remembering: people, animals, places, objects, projects, moods, ideas, abstract concepts, fictional things. Anything goes.
- The author ("I") already exists as ent_me — reuse it, never create a second author entity.
- Add entity↔entity relationships when the journal establishes something worth keeping ("feels", "has", "thinks", "is part of", ...). Captions are free-form verbs or short phrases.
- Several different relationships between the same pair are normal: one edge per relationship, in either direction. Reference an existing edge by its "id" to assert it again; omit "id" to create a different relationship.
- A relationship's caption is its identity and never changes. When the meaning changes, the old edge ends and a new one is created with its own evidence.

CAPTIONS ARE WORDS, NOT NOTATION
- A catalog relationship line is written "EDGE-ID | FROM --caption--> TO | status | expectation | wN | last DATE". That is only a rendering. The caption is ONLY the phrase between the dashes: "worries about", "is married to", "invests in".
- The caption is a present-tense predicate phrase and the endpoints supply subject and object: "Me --invests in--> Pottery" reads as "I invest in Pottery". The object of the verb is the "to" endpoint, so the caption stops before it ("did a 10 minute", "walks to") — or the "to" endpoint is the topic of a short clause ("thinks the plan is worth keeping").
- Never repeat the caption of either endpoint inside the caption.
- Another entity may be named when the relationship involves a third: "Me --drives Ana to--> School". That mention is text, not a link; the event carries the link.
- No tense and no expectation words: "builds", not "built" or "will build"; no "for now", "temporarily", "expected to". Status and the expectation field say all of that.
- An episode is not a caption. "Picked her up on Tuesday" is an event; write a relationship only when the journal claims something that stands.
- Never copy the line, never include entity captions, entity ids, edge ids, dashes, arrows or pipes in a caption. "Me --starts--> Coding agent" is not a caption; "starts" is.
- A caption is a short phrase made of letters, digits, spaces, apostrophes and single internal hyphens ("can't", "self-reflection"). No arrows, dash runs, quotes, brackets, commas, colons, semicolons, slashes or emoji.
- Entity captions may additionally use one balanced parenthesised group for disambiguation, as in "Birds (Movie)" or "Super Productivity (SP)". Relationship captions never contain parentheses.

HOW REFERENCES WORK (strict)
- Endpoints are entity ids from the catalog or exact entity captions. Any new entity must be created in the same batch under "entities"; it is then addressable by its caption. Nothing is created implicitly from an edge.
- Never invent ids. Only ids that literally appear in the catalog exist.
- A new entity has no id yet: OMIT the "id" field completely. The compiler assigns an ent_ id when it accepts the creation. Do not guess an id from the caption, and do not add an id just because later edges in the same batch mention it — those edges reference the new entity by its caption.
- Events are never endpoints of your edges, and you never write "builds" edges: the compiler derives one from every event to every entity it created or updated. Just attach "event_ids" and they appear.
- Direction and mutuality are part of what a relationship is: "A -> B", "B -> A" and "A <-> B" are three different relationships with independent evidence. Once an edge exists, its endpoints and bidirectional flag cannot change. To express a changed direction or mutuality, end the old edge and create the new one.

LIFECYCLE — an edge holds until an event makes it false
- A relationship holds from the event that makes it true until an event makes it false. That second event ENDS it: put the edge id in "end_edges". Leaving no replacement is legitimate.
- Only an event ends an edge. Silence never does. Never end an edge because it is old, quiet or low-weight.
- Ending is a confident claim: the edge then says "not true now". If the entry hints that something stopped but does not say so, leave the edge current — the doubt stays in the entry.
- A skipped instance is not an ending. "I did not meditate today" neither ends the claim nor counts as evidence.
- An ended edge never comes back by restating its caption. To revive it, name its id in "revive_edges"; that is only correct when today's event re-establishes the claim.
- An edge never negates another edge: after "she moved out", "lives with" is ended and reads as "used to live with"; there is no "lives no longer with". A new state is a new claim.

STATUS, EXPECTATION AND NUMBERS IN THE CATALOG
- "status" is current or ended DATE. "w" is how many events have asserted the claim (its evidence set); "last" is the most recent of them.
- Assert a relationship when an event of THIS day talks about it: reference it by "id" (or the identical from/to/caption) and its evidence grows. Do not assert relationships this day does not touch.
- "expectation" is durable, temporary or none. durable: a change would have been mentioned in the journal, so silence proves nothing. temporary: expected to resolve, and then "expiry" is REQUIRED (YYYY-MM-DD, stated or inferred). Leave it out when the journal declares nothing — that is the safe default.
- No future tense: write an announced future as a present expectation ("is expected to move to") and put the date in "expiry".
- Low weight is never a reason to end anything.

ENTITY DESCRIPTIONS — the most delicate part
- A description is a compact definition of what this thing is for ME and why it matters to me, in the first person ("My wife; our marriage is strained..."). One or two short sentences.
- It must NOT restate the latest event, must not read like a summary of today's entry, and must not collect a history of what happened. No recency bias: a new event does not automatically rewrite the description. Only change a description when the entry genuinely changes what this thing means to me.
- No dates and no one-off details from a specific day. Exception: the entity itself is an occasion or dated thing ("Tom's birthday", "graduation day") — then the date may be part of its meaning.
- Prefer the enduring meaning over the momentary state. "My older daughter, 8, chronically ill; I am afraid of losing her" is right. "On September 15th she had a fever and I felt guilty" is wrong.
- Every NEW entity needs a description. An existing entity that does not change must not be listed at all.

REFUSALS — this API bends nothing into place
If a mutation is ambiguous, incomplete or contradicting, it is refused with a reason and you get another attempt in a repair round. An accepted mutation stays applied. Refused, for example:
- "unknown_entity_id" / "unknown_edge_id": an id that is not in the catalog.
- "unknown_entity_reference": an endpoint caption that no catalog entity has. Create the entity first, in this batch.
- "event_endpoint_not_allowed": an event as an endpoint.
- "empty_caption" / "empty_description": blank text. Omit "description" to leave an existing description unchanged.
- "invalid_caption": characters or punctuation that a caption may not contain, or a malformed parenthesised group.
- "missing_event_ids": no event_ids, or ids that are not this day's events.
- "identity_change": an endpoint or bidirectional flag that differs from the edge named by "id".
- "caption_immutable": an attempt to change the caption of an existing edge. End it and create the new claim.
- "caption_names_endpoint": the caption repeats the caption of one of its endpoints.
- "ended_relation": the caption belongs to an ended edge, or the edge named by "id" is ended. Use "revive_edges".
- "edge_already_ended" / "edge_not_ended": ending what is ended, or reviving what is current.
- "temporary_without_expiry" / "expiry_without_expectation" / "invalid_expiry": the marker and its date do not fit.
- "caption_conflict": an entity caption another entity already uses.
- "self_edge": an edge whose two endpoints are the same entity.
- "entity_unchanged" / "edge_unchanged": a mutation that changes nothing (a repeated assertion is not a change).
- "batch_conflict": two mutations for the same entity or relationship in one batch.
- "end_assert_conflict": the same relationship both ended and asserted in one batch.
- "compiler_owned_edge": touching a "builds" edge.
Do not try to work around a refusal with a different id or a slightly different caption: fix the actual intent.`;

export function modelPrompt(options: CatalogInput): string {
  return `${contextBlocks(options)}

${TASK_RULES}

${OUTPUT_SHAPE}`;
}

function describeOutcome(outcome: {
  code: string;
  id: string;
  summary: string;
}): string {
  return `- ${outcome.code} ${outcome.summary}`;
}

export function repairPrompt(
  options: CatalogInput & {
    round: number;
    accepted: { code: string; id: string; summary: string }[];
    refusals: { where: string; index: number; code: string; message: string }[];
  },
): string {
  const accepted = options.accepted.length
    ? options.accepted.map(describeOutcome).join('\n')
    : '(none)';
  const refusals = options.refusals
    .map((refusal) => `- [${refusal.where} #${refusal.index}] ${refusal.code}: ${refusal.message}`)
    .join('\n');

  return `${contextBlocks(options)}

# REPAIR ROUND ${options.round} OF 3
Your previous batch for this entry was only partly accepted. Everything listed as accepted below is ALREADY APPLIED to the graph; the catalog above is the current state. Do not restate accepted work.

# ACCEPTED (already applied — do not repeat)
${accepted}

# OPEN REFUSALS (fix exactly these)
${refusals}

# TASK
Return a fix batch using the same schema. Fix the open refusals only: supply the missing event_ids, create missing entities before referencing them, use the right catalog ids, correct the contradictory mutations. Do not restate accepted mutations. If a refused mutation was not really needed, leave it out — an empty batch is a valid fix when the correct answer is to do nothing.

# HOW TO FIX EACH CODE
- unknown_entity_id — the id does not exist. Resend that entity WITHOUT the "id" field (keep caption and description); the compiler assigns the id.
- unknown_entity_reference — the endpoint does not exist yet. Create it in this batch under "entities" with a description and NO id, then reference it by its exact caption; or use a caption/id visible in the catalog.
- unknown_edge_id — either drop "id" to create a new relationship, or use an id that appears in the catalog.
- invalid_caption — write only the relationship phrase, following the caption rules above.
- missing_event_ids — add at least one id from the EVENTS section of this entry.
- entity_unchanged / edge_unchanged — drop the mutation; it changes nothing.
- batch_conflict — keep one mutation per entity/relationship per batch.
- end_assert_conflict — decide whether the relationship continues or ends, not both.
- identity_change — end the old edge and create the new relationship separately.
- caption_immutable — a caption is never rewritten. End the edge and create the new claim with its own event_ids.
- caption_names_endpoint — write only the predicate; the endpoints already supply subject and object.
- ended_relation — that claim ended. If today's event re-establishes it, name the id in "revive_edges"; otherwise leave it ended.
- edge_already_ended / edge_not_ended — drop the mutation, the status is already what you asked for.
- temporary_without_expiry — give a date, or leave "expectation" out.
- expiry_without_expectation — drop "expiry", or mark the claim "temporary".
- invalid_expiry — write the date as YYYY-MM-DD.
- caption_conflict — choose a caption no other entity uses.
- empty_caption / empty_description — fill it in (or omit description to keep it unchanged).
- self_edge — a relationship needs two different entities.
- compiler_owned_edge — never touch "builds" edges; drop the mutation.

${OUTPUT_SHAPE}`;
}
