import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { execFile } from 'node:child_process';
import { extname, join, normalize, resolve } from 'node:path';
import { readOutput } from '../compile/output.ts';
import { toPayload } from '../view/payload.ts';

export type ServeOptions = {
  dataDir: string;
  port: number;
  open?: boolean;
  /** The built UI. */
  distDir?: string;
};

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

/** Starts a local server over a compiled graph. Resolves when it listens. */
export async function serve(options: ServeOptions): Promise<Server> {
  const dataDir = resolve(options.dataDir);
  const distDir = options.distDir ?? resolve(import.meta.dirname, '../../ui/dist');

  const payload = toPayload(await readOutput(dataDir));
  if (!existsSync(join(distDir, 'index.html'))) {
    throw new Error(`the UI is not built in ${distDir}: run npm run build:ui`);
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

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, '127.0.0.1', resolve);
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  console.log(`serving ${dataDir}\n${url}`);
  if (options.open) execFile('open', [url]);
  return server;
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
