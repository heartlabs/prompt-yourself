import { createReadStream } from 'node:fs';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { execFile } from 'node:child_process';
import { extname, join, normalize, resolve } from 'node:path';

export type ServeOptions = { dataDir: string; port: number; open?: boolean };

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

export async function serve(options: ServeOptions): Promise<void> {
  const dataDir = resolve(options.dataDir);
  const distDir = resolve(import.meta.dirname, '../../ui/dist');

  const payload = await loadData(dataDir);

  if (!existsSync(join(distDir, 'index.html'))) {
    console.error(`UI build missing at ${distDir}. Run: npm run build:ui`);
    process.exit(1);
  }

  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname === '/api/data') {
        response.writeHead(200, { 'content-type': MIME['.json']! });
        response.end(JSON.stringify(payload));
        return;
      }
      await serveStatic(distDir, url.pathname, response);
    } catch (error) {
      console.error(error);
      response.writeHead(500, { 'content-type': 'text/plain' });
      response.end('internal error');
    }
  });

  server.listen(options.port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${options.port}`;
    console.log(`serving ${dataDir}`);
    console.log(`${url}  (${payload.records.length} nodes/edges)`);
    if (options.open) execFile('open', [url]);
  });
}

async function loadData(dataDir: string): Promise<{
  records: unknown[];
  entries: { date: string; path: string; content: string }[];
  changelog: unknown[];
  report: unknown;
  strategy: string;
}> {
  const read = async (name: string): Promise<string> => {
    try {
      return await readFile(join(dataDir, name), 'utf8');
    } catch {
      throw new Error(`missing ${name} in ${dataDir} — run the compile command first`);
    }
  };

  const graphText = await read('graph.jsonl');
  const records = graphText
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));

  const entries = JSON.parse(await read('entries.json')) as { date: string; path: string; content: string }[];
  let changelog: unknown[] = [];
  try {
    changelog = (await readFile(join(dataDir, 'changelog.jsonl'), 'utf8'))
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line));
  } catch {
    // changelog is optional for browsing
  }
  let report: unknown = null;
  try {
    report = JSON.parse(await readFile(join(dataDir, 'compile-report.json'), 'utf8'));
  } catch {
    report = null;
  }
  let strategy = '';
  try {
    strategy = (JSON.parse(await readFile(join(dataDir, 'strategy.json'), 'utf8')) as { strategy: string }).strategy;
  } catch {
    strategy = '';
  }

  return { records, entries, changelog, report, strategy };
}

async function serveStatic(rootDir: string, pathname: string, response: ServerResponse): Promise<void> {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^(\.\.(\/|\\|$))+/, '');
  const candidate = resolve(rootDir, `.${clean}`);
  if (!candidate.startsWith(rootDir)) {
    response.writeHead(403).end();
    return;
  }

  let filePath = candidate;
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = join(filePath, 'index.html');
  } catch {
    filePath = join(rootDir, 'index.html');
  }

  try {
    await stat(filePath);
  } catch {
    response.writeHead(404).end('not found');
    return;
  }

  response.writeHead(200, { 'content-type': MIME[extname(filePath)] ?? 'application/octet-stream' });
  createReadStream(filePath).pipe(response);
}

export function reply(_request: IncomingMessage, response: ServerResponse): void {
  response.end();
}
