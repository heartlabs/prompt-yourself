/** How a comment at a code construct names the requirement it covers. */

import assert from 'node:assert/strict';
import { codeConstructs } from '../../tools/code-constructs.ts';
import { plainTest } from '../support/spec-test.ts';

const none = { markers: [], malformed: [] };

plainTest('a marker names the file and the quoted words', () => {
  assert.deepEqual(codeConstructs('let a;\n/** COVERS: ui.md "One scope." */\nlet b;'), {
    markers: [{ line: 2, file: 'ui.md', words: 'One scope.' }],
    malformed: [],
  });
});

plainTest('a quote may wrap over the lines of a comment, up to an empty line', () => {
  const block = '/**\n * What it is.\n * COVERS: ui.md "One\n *   scope."\n *\n * Not "this".\n */\nlet a;';
  assert.deepEqual(codeConstructs(block).markers, [{ line: 3, file: 'ui.md', words: 'One scope.' }]);
  const lines = '// COVERS: ui.md "One\n// scope."\n//\n// Not "this".\nlet a;';
  assert.deepEqual(codeConstructs(lines).markers, [{ line: 1, file: 'ui.md', words: 'One scope.' }]);
});

plainTest('a marker may stand in a // comment, also behind code', () => {
  const source = 'let a; // COVERS: ui.md "One."\n\t// COVERS: compilation.md "Two."\nlet b;';
  assert.deepEqual(codeConstructs(source).markers, [
    { line: 1, file: 'ui.md', words: 'One.' },
    { line: 2, file: 'compilation.md', words: 'Two.' },
  ]);
});

plainTest('a quote may contain "', () => {
  assert.equal(codeConstructs('/* COVERS: ui.md "It says "off" then." */').markers[0]?.words, 'It says "off" then.');
});

plainTest('one comment may hold several markers', () => {
  const source = '/**\n * COVERS: ui.md "One."\n * COVERS: compilation.md "Two."\n */\nlet a;';
  assert.deepEqual(codeConstructs(source).markers, [
    { line: 2, file: 'ui.md', words: 'One.' },
    { line: 3, file: 'compilation.md', words: 'Two.' },
  ]);
});

plainTest('a marker may name the section', () => {
  assert.deepEqual(codeConstructs('// COVERS: ui.md#Left pane "One."').markers, [
    { line: 1, file: 'ui.md', section: 'Left pane', words: 'One.' },
  ]);
});

plainTest('a SPEC: header is no marker', () => {
  assert.deepEqual(codeConstructs('/** SPEC: ui.md, Persistence. What "one" session holds. */'), none);
});

plainTest('COVERS: in a string, in JSX text or inside a sentence is no marker', () => {
  assert.deepEqual(codeConstructs("const a = '// COVERS: ui.md \"One.\"';"), none);
  assert.deepEqual(codeConstructs('const a = `\n// COVERS: ui.md "One."\n${1}\n// COVERS: ui.md "One."\n`;'), none);
  assert.deepEqual(codeConstructs('const a = <b>// COVERS: ui.md "One."\n// COVERS: ui.md "One."\n</b>;', "a.tsx"), none);
  assert.deepEqual(codeConstructs('/** A comment with COVERS: ui.md "One." */'), none);
});

plainTest('a marker without a known spec file or without a quote is malformed', () => {
  for (const text of ['COVERS: nothing.md "One."', 'COVERS: "One."', "COVERS: ui.md One.", 'COVERS: ui.md ""', "COVERS:"]) {
    assert.deepEqual(codeConstructs(`let a;\n/** ${text} */`), { markers: [], malformed: [{ line: 2, text }] }, text);
  }
});
