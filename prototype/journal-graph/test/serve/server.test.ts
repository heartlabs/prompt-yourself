import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { serve } from '../../src/serve/server.ts';
import type { Payload } from '../../src/view/payload.ts';
import { compile, fakeAgent, tempFolder } from '../support/journal.ts';
import { covers, plainTest, specTest } from '../support/spec-test.ts';

specTest('serve offers the UI and the compiled graph on this computer', [covers('ui.md', '`serve` starts a local server over a compiled graph.')], async () => {
  const { outDir } = await compile({ 'a.md': 'date: 2026-06-04\n* I slept' }, fakeAgent());
  const distDir = tempFolder({ 'index.html': '<title>journal-graph</title>', 'app.js': 'run()' });
  const server = await serve({ dataDir: outDir, port: 0, distDir });
  try {
    const { address, port } = server.address() as AddressInfo;
    assert.equal(address, '127.0.0.1');
    const get = async (path: string) => (await fetch(`http://127.0.0.1:${port}${path}`)).text();
    const payload = JSON.parse(await get('/api/data')) as Payload;
    assert.match(JSON.stringify(payload), /I slept/);
    assert.match(await get('/'), /journal-graph/);
    assert.equal(await get('/app.js'), 'run()');
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

plainTest('serve says when the UI is not built', async () => {
  const { outDir } = await compile({ 'a.md': 'date: 2026-06-04\n* I slept' }, fakeAgent());
  await assert.rejects(serve({ dataDir: outDir, port: 0, distDir: tempFolder() }), /run npm run build:ui/);
});
