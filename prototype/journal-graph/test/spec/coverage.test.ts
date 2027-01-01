/** Every binding sentence of the specs has a test or a code construct that names it. */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { plainTest } from '../support/spec-test.ts';

const ROOT = join(import.meta.dirname, '../..');

plainTest('every binding sentence and table row is quoted by a test or a code construct: npm run spec-coverage', () => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(ROOT, 'tools/spec-coverage.ts')], {
    encoding: 'utf8',
    cwd: ROOT,
  });
  assert.equal(status, 0, stdout + stderr);
});
