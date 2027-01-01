import assert from 'node:assert/strict';
import { eventsPrompt, furtherRoundPrompt, updatePrompt } from '../../src/compile/prompts.ts';
import type { UpdateInput } from '../../src/compile/prompts.ts';
import { startEntry } from '../../src/graph/apply.ts';
import { deriveEdges } from '../../src/graph/derive.ts';
import { covers, plainTest, prompts, specTest } from '../support/spec-test.ts';
import { compilation, edge, edgesOf, send, withEntities } from '../support/compilation.ts';

/** The input for an entry after one with a durable, an expired, an unmarked and an ended edge. */
function input(): UpdateInput {
  const run = compilation(['an old event', 'I sold the car']);
  withEntities(run, 'Car', 'Bus');
  edge(run, 'Bus', 'trusts', { expectation: 'durable' });
  edge(run, 'Bus', 'waits for', { expectation: 'temporary', until: '2026-06-10' });
  edge(run, 'Bus', 'likes', { event_ids: run.eventIds });
  edge(run, 'Car', 'drives');
  send(run, { end_edges: [{ id: edgesOf(run).at(-1)!.id, event_ids: [run.eventIds[1]!] }] });
  startEntry(run, '2026-06-20', ['a new event']);
  return {
    strategy: 'the strategy',
    path: 'today.md',
    date: run.date,
    content: 'text of the entry',
    events: run.eventIds.map((id) => run.graph.events.get(id)!),
    readModel: { entities: [...run.graph.entities.values()], edges: [...deriveEdges(run.graph, run.log).values()] },
  };
}

const further = () =>
  furtherRoundPrompt({ ...input(), round: 1, rounds: 3, accepted: [], refusals: [] });

function saysAll(text: string, ...wanted: (string | RegExp)[]): void {
  for (const words of wanted) {
    if (typeof words === 'string') assert.ok(text.includes(words), `missing: ${words}`);
    else assert.match(text, words);
  }
}

specTest(
  'the update shows strategy, entry, its events and the whole read model, and nothing older',
  [
    covers(
      'compilation.md',
      "For the update, the compile agent sees only the strategy, the entry, the entry's events and the whole read model.",
      'The compile agent sees every edge, current or ended, with its expectation or its ending, its weight and its recency.',
    ),
  ],
  () => {
    const text = updatePrompt(input());
    saysAll(
      text,
      'the strategy',
      'text of the entry',
      'ev_2026-06-20_01: a new event',
      'ent_bus | Bus | what Bus means to me',
      'ent_me --trusts--> ent_bus | current | durable | weight 1 | recency 2026-06-04',
      'ent_me --waits for--> ent_bus | current | temporary until 2026-06-10 (expired) | weight 1 | recency 2026-06-04',
      'ent_me --likes--> ent_bus | current | no expectation | weight 2 | recency 2026-06-04',
      'ent_me --drives--> ent_car | ended 2026-06-04 by ev_2026-06-04_02 | weight 1 | recency 2026-06-04',
    );
    assert.ok(!text.includes('an old event') && !text.includes('I sold the car'), 'no past events');
  },
);

specTest(
  'the compile agent is told to write events in English and in the first person',
  [
    prompts(
      'journal-graph.md',
      "The compile agent SHOULD write events in English and in the first person, regardless of the journal's language.",
    ),
  ],
  () => {
    const text = eventsPrompt({ strategy: 's', path: 'p', date: '2026-06-04', content: 'Heute war ich müde' });
    saysAll(text, 'every description in English, in the first person', 'Even if the entry is written in another language');
  },
);

/** Every instruction of the specs, with the words of the prompt that give it. */
const INSTRUCTIONS: [title: string, quote: string, ...words: (string | RegExp)[]][] = [
  [
    'a durable edge is lasting',
    '**durable** — lasting; a change would have been mentioned in the journal.',
    '"durable": lasting; a change would have been mentioned in the journal',
    'is this lasting, and would the journal mention its end?',
  ],
  [
    'instructions need judgement, so the prompt gives them',
    'A `SHOULD` or a `SHOULD NOT` on the compile agent is an instruction the compile agent follows.',
    '# TASK',
  ],
  [
    'an entity description is a first-person definition',
    'The compile agent SHOULD write an entity description as a compact, first-person definition of what the thing is and why it matters to the author.',
    'A description is a compact, first-person definition of what the thing is and why it matters to me',
  ],
  [
    'an entity description is no history',
    'In an entity description, the compile agent SHOULD NOT restate the newest event, tell a history of what happened or favour new events.',
    'It must NOT restate the newest event, tell a history of what happened or favour new events',
  ],
  [
    'an entity description has no dates',
    'The compile agent SHOULD NOT put dates or one-off details in an entity description, except when the entity *is* a dated occasion ("Tom\'s birthday").',
    'No dates and no one-off details. Exception: the entity itself is a dated occasion ("Tom\'s birthday"',
  ],
  [
    'an entity description changes with the meaning only',
    'Only when the entry changes what the thing means, the compile agent SHOULD update the entity description.',
    'Change a description only when the entry changes what the thing means to me',
    'would this still be right in a few months?',
    'one or two short sentences, at most 300 characters in all, that unite the lasting facts of the old one with the new one',
  ],
  [
    'an assertion of an expired edge calls for a new expectation',
    'When an event asserts an expired edge, the compile agent SHOULD set the expectation anew.',
    'When an event of this entry asserts it, the event has proven the old date wrong: set the expectation anew',
  ],
  [
    'an expectation has a basis',
    'The compile agent SHOULD base an expectation on evidence in the journal or on the nature of what the edge states.',
    'Decide the expectation of every edge you create or revive. Base it on evidence in the journal or on the nature of what the edge states. Write it on every new or revived edge: "durable", "temporary" or, without such a basis, "none"',
    'The caption decides, not the entity it points to',
    /"new_edges": \[[^]*"expectation": "durable \| temporary \| none"[^]*"revive_edges": \[[^]*"expectation": "durable \| temporary \| none"/,
  ],
  [
    'the example of a durable edge',
    '*Example:* `Me --is married to--> Ana` is durable in most cultures.',
    '"Me --is married to--> Ana" is durable in most cultures',
  ],
  [
    'the example of an edge without an expectation',
    '`Me --feels tired of--> Work` has no expectation, unless the journal shows a constant predicament.',
    '"Me --feels tired of--> Work" has no expectation, unless the journal shows a constant predicament',
  ],
  [
    'a hint does not end an edge',
    'When the journal hints that an edge stopped holding but does not say so, the compile agent SHOULD NOT end the edge.',
    'If the entry hints that an edge stopped holding but does not say so, do not end it',
  ],
  [
    'a single happening is no edge',
    'The compile agent SHOULD NOT write a single happening as an edge.',
    'A single happening is an event, never an edge',
  ],
  [
    'no edge negates another one',
    'The compile agent SHOULD NOT write an edge that negates another edge.',
    'Never write an edge that negates another edge',
  ],
  [
    'the example of a negation',
    '*Example:* After "she moved out", `lives with` is ended and reads as "used to live with"; there is no `lives no longer with`.',
    'after "she moved out", "lives with" is ended and reads as "used to live with"; there is no "lives no longer with"',
  ],
  [
    'a caption is a present-tense predicate phrase',
    'The compile agent SHOULD write a caption as a present-tense predicate phrase.',
    'A caption is a present-tense predicate phrase',
  ],
  [
    'the entities supply subject and object',
    'The two entities supply subject and object.',
    'the two entities supply subject and object',
  ],
  ['the example of a caption', '*Example:* `Me --invests in--> Pottery`.', '"Me --invests in--> Pottery"'],
  [
    'no expectation in a caption',
    'The compile agent SHOULD NOT put an expectation in a caption: no dates, no "for now", no "temporarily", no "expected to".',
    'No expectation in a caption: no dates, no "for now", no "temporarily", no "expected to"',
  ],
  [
    'a future fact is an expectation now',
    'The compile agent SHOULD write a future fact as something expected now, `is expected to move to`, with a temporary expectation until the date.',
    'Write a future fact as something expected now: "is expected to move to", with a temporary expectation until the date',
  ],
  [
    'the only exception to the ban on "expected to"',
    'This wording is the only exception to the ban on "expected to".',
    'This wording is the only exception to the ban on "expected to"',
  ],
];

for (const [title, quote, ...words] of INSTRUCTIONS) {
  const file = quote.startsWith('A `SHOULD`') ? 'compilation.md' : 'journal-graph.md';
  specTest(`prompt, in every round: ${title}`, [prompts(file, quote)], () => {
    saysAll(updatePrompt(input()), ...words);
    saysAll(further(), ...words);
  });
}

specTest(
  'the prompt says how expectations are given, kept, removed and decided anew',
  [
    prompts(
      'journal-graph.md',
      'When the compile agent creates or revives an edge, the compile agent decides the expectation anew.',
    ),
  ],
  () => {
    saysAll(
      updatePrompt(input()),
      'Ending an edge removes its expectation. When you revive an edge, decide the expectation anew',
      'the date the journal announces ("the bus starts on the 20th") or the one you infer',
      '"none" removes it',
    );
  },
);

plainTest('the prompt has one list for new entities and one for changed ones, with the reason before the new text', () => {
  for (const text of [updatePrompt(input()), further()]) {
    saysAll(text, /"new_entities": \[\s*\{ "caption"/, /"changed_entities": \[\s*\{ "id"[^\n]*"reason"[^\n]*"description"/);
  }
});
