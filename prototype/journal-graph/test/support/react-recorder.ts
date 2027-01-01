/**
 * Stands in for `react` and its JSX runtime when a test renders the UI. It remembers the elements of
 * the last rendering, so that a test can use their handlers, and keeps the state between renderings,
 * so that the next one shows what a click changed.
 *
 * State belongs to the name and the key of a component, and goes when a rendering leaves the component
 * out. Two components of the same name on one page would share it; the UI has none with state.
 */

import * as React from 'react';
import type { ReactNode } from 'react';
import { Fragment, jsxDEV as create } from 'react/jsx-dev-runtime';

export type Element = { type: string; props: Record<string, any> };
type Mounted = { states: unknown[]; effects: { run: () => unknown; done: boolean }[] };

export let elements: Element[] = [];
const mounted = new Map<string, Mounted>();
let rendered = new Set<string>();
let current: Mounted;
let nextState = 0;
let nextEffect = 0;

/** Forgets every state: the page is loaded anew. */
export function reload(): void {
  mounted.clear();
}

export function startRendering(): void {
  elements = [];
  rendered = new Set();
  enter('the page');
}

function enter(id: string): void {
  rendered.add(id);
  current = mounted.get(id) ?? { states: [], effects: [] };
  mounted.set(id, current);
  nextState = 0;
  nextEffect = 0;
}

/** Runs each effect once. The UI only uses effects without dependencies, for its listeners. */
export function endRendering(): void {
  for (const [id, { effects }] of mounted) {
    if (!rendered.has(id)) mounted.delete(id);
    else for (const effect of effects) if (!effect.done) effect.run();
    for (const effect of effects) effect.done = true;
  }
}

export function useState<T>(initial: T | (() => T)): [T, (next: T) => void] {
  const { states } = current;
  const at = nextState++;
  if (!(at in states)) states[at] = typeof initial === 'function' ? (initial as () => T)() : initial;
  return [states[at] as T, (next) => void (states[at] = next)];
}

export function useEffect(run: () => unknown): void {
  current.effects[nextEffect++] ??= { run, done: false };
}

export const useMemo = React.useMemo;

export { Fragment };

/** `rest` holds what React checks in development. */
export function jsxDEV(type: any, props: { children?: ReactNode }, key?: any, ...rest: any[]): ReactNode {
  const [isStatic, source, self] = rest;
  if (typeof type === 'string') elements.push({ type, props });
  if (typeof type !== 'function') return create(type, props, key, isStatic, source, self);
  const Component = (given: object): ReactNode => {
    enter(`${type.name} ${key ?? ''}`);
    return type(given);
  };
  return create(Component, props, key, isStatic, source, self);
}
