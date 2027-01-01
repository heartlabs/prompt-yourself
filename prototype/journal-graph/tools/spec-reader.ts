/**
 * Reads the spec set in `specs/` as data, for the spec coverage.
 *
 * Adapted copy of `workflow/tools/spec-reader.ts`: a section headed `Context` or `About`, a
 * `*Why:*` line and a pointer line bind nothing; every other sentence and table row is a
 * requirement.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SPECS_DIR = join(import.meta.dirname, '..', 'specs');

/** The requirement files. The glossary and the README only point to them. */
export const REQUIREMENT_FILES = ['journal-graph.md', 'compilation.md', 'ui.md'] as const;
export type SpecFile = (typeof REQUIREMENT_FILES)[number];

export type BlockKind = 'text' | 'bullet' | 'why' | 'example' | 'pointer' | 'row' | 'quote';

export type Block = {
  /** Headings from the title down to the section holding the block. */
  path: string[];
  kind: BlockKind;
  /** The block on one line, without its bullet. */
  text: string;
  binding: boolean;
};

export function normalise(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function kindOf(line: string): BlockKind | null {
  const text = line.trim();
  if (/^\*Why:\*/.test(text)) return 'why';
  if (/^\*Example:\*/.test(text)) return 'example';
  if (/^\*See also:\*/.test(text)) return 'pointer';
  if (/^\|/.test(text)) return 'row';
  if (/^>/.test(text)) return 'quote';
  if (/^(-|\d+\.) /.test(text)) return 'bullet';
  return null;
}

export function readBlocks(file: SpecFile): Block[] {
  const blocks: Block[] = [];
  const path: string[] = [];
  let open: { kind: BlockKind; lines: string[] } | null = null;

  const close = () => {
    if (!open) return;
    const inContext = path.some((heading) => heading === 'Context' || heading === 'About');
    const unbound = open.kind === 'why' || open.kind === 'pointer';
    blocks.push({
      path: path.filter(Boolean),
      kind: open.kind,
      text: normalise(open.lines.join(' ').replace(/^(-|\d+\.) /, '')),
      binding: !inContext && !unbound,
    });
    open = null;
  };

  for (const line of readFileSync(join(SPECS_DIR, file), 'utf8').split('\n')) {
    const heading = /^(#+) (.*)$/.exec(line);
    if (heading) {
      close();
      const depth = heading[1]!.length;
      path.length = depth - 1;
      path[depth - 1] = heading[2]!.trim();
      continue;
    }
    if (line.trim() === '') {
      close();
      continue;
    }
    const kind = kindOf(line);
    if (kind) {
      close();
      open = { kind, lines: [line.trim()] };
      continue;
    }
    if (!open) open = { kind: 'text', lines: [] };
    open.lines.push(line.trim());
  }
  close();
  return blocks;
}

/** The sentences of a block. A table row counts as one. */
export function sentencesOf(block: Block): string[] {
  if (block.kind === 'row') return [block.text];
  return block.text.split(/(?<=[.!?]\)?)\s+(?=[A-Z`*"])/).map(normalise).filter(Boolean);
}
