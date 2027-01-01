import assert from 'node:assert/strict';
import { readFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { readOutput } from '../../src/compile/output.ts';
import { runCompile } from '../../src/compile/run.ts';
import { scanJournal } from '../../src/compile/scan.ts';
import { covers, plainTest, prompts, specTest } from '../support/spec-test.ts';
import { compile, fakeAgent, STRATEGY, tempFolder } from '../support/journal.ts';

specTest(
  'a journal is every markdown file below the folder, one per entry',
  [
    covers(
      'compilation.md',
      'A **journal** is a folder tree of markdown files that form one chronological record.',
      '`compile <folder>` scans the folder recursively for `**/*.md`.',
      "One file is one day's entry.",
    ),
  ],
  async () => {
    const files = {
      'b.md': 'date: 2026-06-02\n* b',
      'a.txt': 'no journal',
      '2026/06/deep.md': 'date: 2026-06-01\n* deep\n* deeper',
    };
    assert.deepEqual((await scanJournal(tempFolder(files))).map(({ path }) => path), ['2026/06/deep.md', 'b.md']);
    const { report } = await compile(files, fakeAgent());
    assert.deepEqual(report.entries.map(({ date, events }) => [date, events]), [['2026-06-01', 2], ['2026-06-02', 1]]);
  },
);

specTest(
  'the survey reads the whole journal first, and its strategy goes into every later call',
  [
    covers(
      'compilation.md',
      'The compile agent first surveys the whole journal and derives an extraction **strategy**.',
      'The compile agent follows the strategy for every entry.',
      'The compiler stores the strategy for inspection.',
    ),
    prompts(
      'compilation.md',
      'The strategy says how dates are encoded, what counts as one event, what is boilerplate and how entities are named.',
    ),
  ],
  async () => {
    const agent = fakeAgent();
    const { outDir } = await compile({ 'a.md': 'date: 2026-06-01\n* first', 'b.md': 'date: 2026-06-02\n* second' }, agent);
    const [survey, ...later] = agent.seen;
    assert.match(survey!.user, /first[\s\S]*second/);
    for (const wanted of [/date can be determined/, /what counts as ONE event/, /not journal content/, /entities should be captioned/]) {
      assert.match(survey!.user, wanted);
    }
    assert.equal(later.length, 5, 'dates, and per entry its events and its update');
    for (const call of later) assert.ok(call.user.includes(STRATEGY), call.label);
    assert.equal(JSON.parse(readFileSync(join(outDir, 'strategy.json'), 'utf8')).strategy, STRATEGY);
  },
);

specTest(
  'the compile agent dates a file from path and content, and the compiler knows no date rule',
  [
    covers(
      'compilation.md',
      'The compile agent assigns each file a date from its content and/or path — never filesystem timestamps.',
      'The compiler holds no hardcoded date rule.',
      'The compiler skips and reports files without a determinable date.',
    ),
  ],
  async () => {
    const journalDir = tempFolder({ '2020-01-01.md': 'date: 2026-06-01\n* the agent decides', '2020-01-02.md': '* no date in here' });
    utimesSync(join(journalDir, '2020-01-02.md'), new Date('2021-03-03'), new Date('2021-03-03'));
    const agent = fakeAgent();
    const report = await runCompile({ journalDir, outDir: tempFolder(), chat: agent, log: () => {} });
    assert.deepEqual(report.entries.map(({ date, path }) => [date, path]), [['2026-06-01', '2020-01-01.md']]);
    assert.deepEqual(report.skipped, [{ path: '2020-01-02.md', reason: 'no date determined' }]);
    const dates = agent.seen.find(({ label }) => label.startsWith('dates'))!.user;
    assert.match(dates, /2020-01-02\.md\n\* no date in here/);
    assert.match(dates, /Use only the path and the content/);
    assert.ok(!dates.includes('2021'));
  },
);

specTest(
  'of several files with one date the first is kept, the others are reported',
  [
    covers(
      'compilation.md',
      'When several files have the same date, the compiler keeps the first file it finds.',
      'The compiler skips and reports every other file with that date.',
    ),
  ],
  async () => {
    const { report } = await compile(
      { 'a.md': 'date: 2026-06-01\n* a', 'b.md': 'date: 2026-06-01\n* b', 'c/c.md': 'date: 2026-06-01\n* c' },
      fakeAgent(),
    );
    assert.deepEqual(report.entries.map(({ path }) => path), ['a.md']);
    assert.deepEqual(report.duplicate_dates.map(({ kept, skipped }) => [kept, skipped]), [['a.md', 'b.md'], ['a.md', 'c/c.md']]);
  },
);

specTest(
  'entries are compiled in the order of their dates',
  [covers('compilation.md', 'The compiler compiles entries chronologically.')],
  async () => {
    const { outDir } = await compile(
      { 'a.md': 'date: 2026-06-03\n* c', 'b.md': 'date: 2026-06-01\n* a', 'c.md': 'date: 2026-06-02\n* b' },
      fakeAgent(),
    );
    const { graph, entries } = await readOutput(outDir);
    assert.deepEqual([...graph.events.values()].map(({ description }) => description), ['a', 'b', 'c']);
    assert.deepEqual(entries.map(({ date }) => date), ['2026-06-01', '2026-06-02', '2026-06-03']);
  },
);

plainTest('a second run reuses the survey, and --limit compiles the first entries only', async () => {
  const files = { 'a.md': 'date: 2026-06-01\n* a', 'b.md': 'date: 2026-06-02\n* b' };
  const { outDir } = await compile(files, fakeAgent());
  const agent = fakeAgent();
  const { report } = await compile(files, agent, { outDir, limit: 1 });
  assert.deepEqual(agent.seen.map(({ label }) => label.split(' ')[0]), ['events', 'update']);
  assert.equal(report.entries.length, 1);
});
