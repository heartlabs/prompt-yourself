/** A small compilation without files, network or LLM. */

import { compilationOf, startEntry } from '../../src/graph/apply.ts';
import type { Compilation } from '../../src/graph/apply.ts';
import { applyAnswer, entityByCaption } from '../../src/graph/check.ts';
import type { Answer, ProposedNewEdge } from '../../src/graph/check.ts';
import { deriveEdges } from '../../src/graph/derive.ts';
import type { EdgeView } from '../../src/graph/derive.ts';
import { initialGraph } from '../../src/graph/types.ts';

export const JUNE_4 = '2026-06-04';

/** A compilation that has read one entry with these events. */
export function compilation(descriptions: string[] = ['something happened'], date = JUNE_4): Compilation {
  const started = compilationOf(initialGraph());
  startEntry(started, date, descriptions);
  return started;
}

export function answer(partial: Partial<Answer> & Record<string, unknown>): Answer {
  return { new_entities: [], changed_entities: [], new_edges: [], asserted_edges: [], end_edges: [], revive_edges: [], ...partial };
}

/** The codes of the refusals an answer gets. */
export function send(target: Compilation, partial: Partial<Answer> & Record<string, unknown>): string[] {
  return applyAnswer(target, answer(partial)).refusals.map((refusal) => refusal.code);
}

export function refusalsOf(target: Compilation, partial: Partial<Answer> & Record<string, unknown>) {
  return applyAnswer(target, answer(partial)).refusals;
}

/** Creates entities, caused by the first event of the entry. */
export function withEntities(target: Compilation, ...captions: string[]): void {
  const codes = send(target, {
    new_entities: captions.map((caption) => ({
      caption,
      description: `what ${caption} means to me`,
      event_ids: [target.eventIds[0]!],
    })),
  });
  if (codes.length > 0) throw new Error(`refused: ${codes.join(', ')}`);
}

/** Sends one change under "new_edges" from the author, and returns the codes of its refusals. */
export function edge(target: Compilation, to: string, caption: string, more: Partial<ProposedNewEdge> = {}): string[] {
  return send(target, {
    new_edges: [{ from: 'Me', to, caption, event_ids: [target.eventIds[0]!], ...more }],
  });
}

export function edgesOf(target: Compilation): EdgeView[] {
  return [...deriveEdges(target.graph, target.log).values()];
}

export function onlyEdge(target: Compilation): EdgeView {
  const edges = edgesOf(target);
  if (edges.length !== 1) throw new Error(`expected one edge, found ${edges.length}`);
  return edges[0]!;
}

export function entity(target: Compilation, caption: string) {
  return entityByCaption(target.graph, caption);
}

export function eventEdges(target: Compilation): string[] {
  return [...target.graph.eventEdges.keys()].sort();
}
