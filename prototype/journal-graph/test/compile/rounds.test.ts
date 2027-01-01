import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkConsistency } from '../../src/compile/consistency.ts';
import { CancelCompile } from '../../src/compile/llm.ts';
import { readOutput } from '../../src/compile/output.ts';
import { covers, plainTest, specTest } from '../support/spec-test.ts';
import { compile, fakeAgent, tempFolder } from '../support/journal.ts';

const ONE = { 'a.md': 'date: 2026-06-01\n* I hate olives' };
const EVENT = ['ev_2026-06-01_01'];
const OLIVES = { caption: 'Olives', description: 'food I avoid', event_ids: EVENT };
const HATES = { from: 'Me', to: 'Olives', caption: 'hates', event_ids: EVENT };

specTest(
  'the compiler runs the compilation and checks, the compile agent answers every call',
  [
    covers(
      'compilation.md',
      '**Compiler** — the program that runs the compilation, checks changes to the graph and refuses those that break a rule.',
      '**Compile agent** — the LLM in every role of the compilation, including the survey and the dating of files.',
      'Per entry the compile agent first extracts events, then updates the read model.',
    ),
  ],
  async () => {
    const agent = fakeAgent(() => ({ new_entities: [OLIVES], new_edges: [HATES] }));
    const { outDir, report } = await compile(ONE, agent);
    assert.deepEqual(agent.seen.map(({ label }) => label.split(' ')[0]), ['survey', 'dates', 'events', 'update']);
    const { graph } = await readOutput(outDir);
    assert.deepEqual([...graph.edges.values()].map(({ caption }) => caption), ['hates']);
    assert.deepEqual(report.counts, { events: 1, entities: 2, edges: 1, ended_edges: 0, revivals: 0, event_edges: 2 });
  },
);

specTest(
  'the compile agent gets at most three further rounds, then the compilation is cancelled',
  [
    covers(
      'compilation.md',
      'After its first attempt at an entry, the compile agent has at most three further rounds to fix the refused changes.',
      'If the last round still has a refused change, the compiler cancels the compilation with an error.',
      'Accepted changes stay applied.',
    ),
  ],
  async () => {
    const outDir = tempFolder();
    const agent = fakeAgent((_call, round) => ({ new_entities: round === 0 ? [OLIVES] : [], new_edges: [{ ...HATES, to: 'Capers' }] }));
    await assert.rejects(compile(ONE, agent, { outDir }), (error) => error instanceof CancelCompile && /unknown_entity/.test(error.message));
    assert.equal(agent.seen.filter(({ label }) => label.startsWith('update')).length, 4);
    const { graph, report } = await readOutput(outDir);
    assert.ok(graph.entities.has('ent_olives'));
    assert.equal(report.refusals.length, 4);
    assert.deepEqual(report.cancelled!.open.map(({ round, code }) => [round, code]), [[3, 'unknown_entity']]);
    await checkConsistency(outDir);

    const late = fakeAgent((_call, round) => (round < 3 ? { new_edges: [HATES] } : { new_entities: [OLIVES], new_edges: [HATES] }));
    const { report: fixed } = await compile(ONE, late);
    assert.equal(fixed.entries[0]!.further_rounds, 3);
    assert.equal(fixed.cancelled, undefined);
  },
);

specTest(
  'a further round shows the refused change, the rule, what to do instead, and what is accepted',
  [covers('compilation.md', 'A refusal names the refused change, the rule the change broke and what to do instead.')],
  async () => {
    const agent = fakeAgent((_call, round) => (round === 0 ? { new_entities: [OLIVES], new_edges: [{ ...HATES, to: 'Capers' }] } : {}));
    const { report } = await compile(ONE, agent);
    const { user } = agent.seen.at(-1)!;
    const [refusal] = report.refusals;
    assert.match(user, /FURTHER ROUND 1 OF 3/);
    assert.ok(user.includes(JSON.stringify(refusal!.change)));
    assert.ok(user.includes(refusal!.rule));
    assert.ok(user.includes(refusal!.instead));
    assert.match(user, /entity_created ent_olives "Olives"/);
    assert.match(user, /ent_olives \| Olives \| food I avoid/, 'the read model is the current one');
  },
);

specTest(
  'the report lists every refusal and the outcome of every accepted change',
  [covers('compilation.md', 'The compile report lists every refusal and the outcome of every accepted change.')],
  async () => {
    const agent = fakeAgent((_call, round) => (round === 0 ? { new_edges: [HATES] } : { new_entities: [OLIVES], new_edges: [HATES] }));
    const { outDir } = await compile(ONE, agent);
    const { log, report } = await readOutput(outDir);
    assert.deepEqual(report.refusals.map(({ date, round, where, index, code }) => [date, round, where, index, code]), [
      ['2026-06-01', 0, 'new_edges', 0, 'unknown_entity'],
    ]);
    assert.deepEqual(report.outcomes.map(({ round, code }) => [round, code]), [
      [0, 'event_created'],
      [1, 'entity_created'],
      [1, 'edge_created'],
    ]);
    assert.equal(report.outcomes.length, log.length);
  },
);

specTest(
  'the consistency check passes on a new output and fails on an altered one',
  [covers('journal-graph.md', 'A consistency check recomputes the graph from the change log and fails on drift.')],
  async () => {
    const { outDir } = await compile(ONE, fakeAgent(() => ({ new_entities: [OLIVES], new_edges: [HATES] })));
    await checkConsistency(outDir);
    const path = join(outDir, 'graph.jsonl');
    writeFileSync(path, readFileSync(path, 'utf8').replace('"hates"', '"loves"'));
    await assert.rejects(checkConsistency(outDir), /differs from its change log in 1 place/);
  },
);

plainTest('an output of an older version says to compile again', async () => {
  const old = tempFolder({ 'graph.jsonl': '{"type":"event","id":"ev_x"}\n' });
  await assert.rejects(readOutput(old), /compiled by an older version, compile the journal again/);
  await assert.rejects(readOutput(tempFolder()), /compile a journal into it first/);
});
