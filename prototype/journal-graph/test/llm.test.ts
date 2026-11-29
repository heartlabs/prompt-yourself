import test from 'node:test';
import assert from 'node:assert/strict';
import { truncationMessage } from '../src/compile/llm.ts';

test('a truncated answer is an error that names the limit, not a shape error', () => {
  const message = truncationMessage({
    finishReason: 'length',
    maxTokens: 16000,
    completionTokens: 16000,
    label: 'model 2026-10-19',
  });
  assert.ok(message, 'length must produce a message');
  assert.match(message!, /max_tokens=16000/);
  assert.match(message!, /truncated/);
  assert.match(message!, /model 2026-10-19/, 'the failing call is named');
});

test('a completed answer is not a truncation', () => {
  for (const finishReason of ['stop', 'tool_calls', undefined]) {
    assert.equal(
      truncationMessage({ finishReason, maxTokens: 16000, completionTokens: 900, label: 'x' }),
      null,
    );
  }
});
