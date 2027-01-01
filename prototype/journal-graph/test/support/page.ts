/** The real UI on a compiled graph, rendered with react-dom/server. Clicks use the real handlers. */

import { join } from 'node:path';
import { after } from 'node:test';
import type { ReactNode } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import type { Payload } from '../../src/view/payload.ts';
import type { Element } from './react-recorder.ts';

const ROOT = join(import.meta.dirname, '../..');
const RECORDER = join(import.meta.dirname, 'react-recorder.ts');

const vite = await createServer({
  root: join(ROOT, 'ui'),
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  plugins: [
    react(),
    {
      name: 'record-react',
      enforce: 'post',
      // Vite does not ask plugins to resolve a package for the server, so the import itself changes.
      transform: (code, id) =>
        id.includes('/ui/') ? code.replace(/from (["'])react(\/jsx-dev-runtime)?\1/g, `from ${JSON.stringify(RECORDER)}`) : undefined,
    },
  ],
});
after(() => vite.close());

const recorder = (await vite.ssrLoadModule(RECORDER)) as typeof import('./react-recorder.ts');
const { Browser } = (await vite.ssrLoadModule('/App.tsx')) as { Browser: (props: { payload: Payload }) => ReactNode };

/** The part of the browser the UI uses: the history with its back button, and the listeners. */
function fakeWindow() {
  const listeners: { type: string; listener: (event: any) => void }[] = [];
  const entries: unknown[] = [null];
  const fire = (type: string, event: object) => {
    for (const item of listeners) if (item.type === type) item.listener(event);
  };
  return {
    fire,
    addEventListener: (type: string, listener: (event: any) => void) => void listeners.push({ type, listener }),
    removeEventListener: () => {},
    history: {
      get state() {
        return entries.at(-1);
      },
      pushState: (state: unknown) => void entries.push(state),
      back() {
        entries.pop();
        fire('popstate', { state: entries.at(-1) });
      },
    },
  };
}

/** The text below an element, as far as it is not inside another component. */
function textOf(node: unknown): string {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return textOf((node as { props?: { children?: unknown } } | null)?.props?.children ?? []);
}

export function openPage(payload: Payload) {
  const browser = fakeWindow();
  (globalThis as { window?: unknown }).window = browser;
  recorder.reload();
  let html = '';
  const render = () => {
    recorder.startRendering();
    html = renderToStaticMarkup(createElement(Browser, { payload }));
    recorder.endRendering();
  };
  render();

  const has = (element: Element, className: string) => String(element.props.className ?? '').split(' ').includes(className);
  const find = (what: string, text = '') => {
    const [type, className] = what.split('.');
    const found = recorder.elements.filter(
      (element) => (!type || element.type === type) && (!className || has(element, className)) && textOf(element.props.children).includes(text),
    );
    if (found.length === 0) throw new Error(`no ${what} with "${text}"`);
    return found;
  };
  return {
    browser,
    /** The markup of a pane, without tags. */
    html: () => html,
    text: (pane?: 'left' | 'center' | 'right') => {
      const [, left = '', center = '', right = ''] = html.split(/<(?:aside|section) class="panel (?:left|center|right)">/);
      return unescape(pane ? { left, center, right }[pane] : html);
    },
    find,
    count: (what: string, text?: string) => {
      try {
        return find(what, text).length;
      } catch {
        return 0;
      }
    },
    click(what: string, text?: string) {
      find(what, text)[0]!.props.onClick();
      render();
    },
    /** Changes an input, a toggle or a select. */
    change(what: string, target: object, at = 0) {
      find(what)[at]!.props.onChange({ target });
      render();
    },
    /** What the browser does by itself, such as its back button. */
    outside(act: () => void) {
      act();
      render();
    },
  };
}

function unescape(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}
