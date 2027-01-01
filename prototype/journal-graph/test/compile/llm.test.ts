import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ChangesAnswer, EventsAnswer } from '../../src/compile/answers.ts';
import { CancelCompile, ChatClient, RETRY_BUDGET } from '../../src/compile/llm.ts';
import { covers, plainTest, specTest } from '../support/spec-test.ts';
import { tempFolder } from '../support/journal.ts';

const CALL = { label: 'events of the day', system: 'system', user: 'user', maxTokens: 100, temperature: 0 };

/** A client whose network gives these answers in turn, and repeats the last one. */
function client(answers: { content?: string; finish_reason?: string; status?: number }[], cacheDir?: string, malformedDir?: string) {
  const logged: string[] = [];
  const requests: { url: string; body: { model: string } }[] = [];
  const chat = new ChatClient({
    apiKey: 'key',
    model: 'deepseek-flash',
    ...(cacheDir ? { cacheDir, useCache: true } : {}),
    ...(malformedDir ? { malformedDir } : {}),
    log: (message) => logged.push(message),
    sleep: async () => {},
    fetch: async (url, init) => {
      const { content = '', finish_reason = 'stop', status = 200 } = answers[Math.min(requests.length, answers.length - 1)]!;
      requests.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason }] }), { status });
    },
  });
  return { chat, requests, logged };
}

const GOOD = { content: '{"events":[{"description":"I slept"}]}' };

specTest('the LLM is hosted DeepSeek', [covers('compilation.md', 'The LLM is hosted DeepSeek.')], async () => {
  const { chat, requests } = client([GOOD]);
  assert.deepEqual(await chat.json(CALL, EventsAnswer), { events: [{ description: 'I slept' }] });
  assert.equal(requests[0]!.url, 'https://api.deepseek.com/chat/completions');
  assert.equal(requests[0]!.body.model, 'deepseek-flash');
});

specTest(
  'malformed output is retried, over all calls, until the budget is exceeded',
  [
    covers(
      'compilation.md',
      'The compiler retries malformed model output within a global budget.',
      'When the retries exceed the budget, the compiler cancels the compilation.',
    ),
  ],
  async () => {
    const bad = [{ content: 'no json' }, { content: '' }, { content: '{"events":[{}]}' }, { content: '{}' }];
    const { chat, requests } = client([...bad, GOOD, { content: 'never again json' }]);
    await chat.json(CALL, EventsAnswer);
    assert.deepEqual([requests.length, chat.stats.retries], [5, 4], 'more than two attempts in a row');

    await assert.rejects(chat.json(CALL, EventsAnswer), (error) => error instanceof CancelCompile && /retry budget of 10/.test(error.message));
    assert.equal(chat.stats.retries, RETRY_BUDGET);
    assert.equal(requests.length, 5 + 1 + (RETRY_BUDGET - 4), 'the second call only had what the first one left');
  },
);

specTest(
  'an event without a description is malformed, not dropped, and there is no limit to their number',
  [covers('compilation.md', 'The compiler coerces, guesses or silently drops nothing.')],
  () => {
    assert.equal(EventsAnswer.safeParse({ events: [{ description: 'a' }, { description: ' \n ' }] }).success, false);
    assert.equal(EventsAnswer.safeParse({ events: [{ description: 'a', mood: 'sad' }] }).success, false);
    assert.deepEqual(EventsAnswer.parse({ events: [] }), { events: [] });
    const many = Array.from({ length: 400 }, (_, index) => ({ description: `event ${index}` }));
    assert.equal(EventsAnswer.parse({ events: many }).events.length, 400);
    // Unknown keys of a change stay, so that the check can refuse the change.
    const answer = { new_entities: [{ caption: 'X', color: 'red' }], retire_edges: [] };
    assert.deepEqual(ChangesAnswer.parse(answer), { ...answer, changed_entities: [], new_edges: [], asserted_edges: [], end_edges: [], revive_edges: [] });
  },
);

plainTest('a malformed answer is kept with its call and the reason, and the log names the file', async () => {
  const folder = join(tempFolder(), 'malformed');
  const bad = [{ content: '{"events": [oops' }, { content: '{}' }];
  const { chat, logged } = client([...bad, GOOD], undefined, folder);
  await chat.json(CALL, EventsAnswer);
  assert.deepEqual(readdirSync(folder).sort(), ['1.json', '2.json']);
  const [first, second] = ['1.json', '2.json'].map((name) => JSON.parse(readFileSync(join(folder, name), 'utf8')));
  assert.deepEqual([first.label, first.answer], [CALL.label, '{"events": [oops']);
  assert.match(first.reason, /^the response was not valid JSON: .*(token|JSON)/);
  assert.deepEqual([second.label, second.answer], [CALL.label, '{}']);
  assert.match(second.reason, /^events: /);
  assert.ok(logged[0]!.includes(join(folder, '1.json')) && logged[1]!.includes(join(folder, '2.json')));

  // A later run into the same folder overwrites nothing.
  await client([bad[1]!, GOOD], undefined, folder).chat.json(CALL, EventsAnswer);
  assert.equal(readdirSync(folder).length, 3);
});

plainTest('without a malformed answer there is no folder for them', async () => {
  const folder = join(tempFolder(), 'malformed');
  await client([{ status: 503 }, GOOD], undefined, folder).chat.json(CALL, EventsAnswer);
  assert.equal(existsSync(folder), false);
});

plainTest('a truncated answer is an error at once, and names the limit and the call', async () => {
  const { chat, requests } = client([{ content: '{"events":[', finish_reason: 'length' }]);
  await assert.rejects(chat.json(CALL, EventsAnswer), /"events of the day" hit max_tokens=100 .*truncated/);
  assert.equal(requests.length, 1);
});

plainTest('a busy server is retried, a rejected key is not', async () => {
  const busy = client([{ status: 503 }, GOOD]);
  await busy.chat.json(CALL, EventsAnswer);
  assert.equal(busy.requests.length, 2);
  const rejected = client([{ status: 401 }]);
  await assert.rejects(rejected.chat.json(CALL, EventsAnswer), CancelCompile);
  assert.equal(rejected.requests.length, 1);
});

plainTest('a timeout while the body of the answer is read is retried', async () => {
  let requests = 0;
  const chat = new ChatClient({
    apiKey: 'key',
    model: 'deepseek-flash',
    sleep: async () => {},
    fetch: async () => {
      requests++;
      const body = new ReadableStream({ start: (stream) => stream.error(new Error('aborted due to timeout')) });
      return requests === 1 ? new Response(body) : Response.json({ choices: [{ message: GOOD }] });
    },
  });
  await chat.json(CALL, EventsAnswer);
  assert.deepEqual([requests, chat.stats.retries], [2, 1]);
});

plainTest('a cached answer costs no call', async () => {
  const cacheDir = tempFolder();
  await client([GOOD], cacheDir).chat.json(CALL, EventsAnswer);
  const second = client([GOOD], cacheDir);
  await second.chat.json(CALL, EventsAnswer);
  assert.deepEqual([second.requests.length, second.chat.stats.cached], [0, 1]);
});
