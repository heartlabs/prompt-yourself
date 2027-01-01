/** Rules for captions, and how two captions are compared. */

/** Collapses whitespace only, never shortens. */
export function tidy(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Captions are compared with separators folded away, so "garden-shed",
 * "garden_shed" and "Garden  Shed" are the same entity.
 * Parentheses are preserved: "Birds (Movie)" stays distinct from "Birds (Animal)".
 */
export function normalizeCaption(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[-_.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugify(value: string, maxLength = 48): string {
  const slug = value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
  return slug || 'x';
}

/** Whether the caption of an edge repeats the caption of an entity, compared as whole words. */
export function repeatsCaption(edgeCaption: string, entityCaption: string): boolean {
  return ` ${normalizeCaption(edgeCaption)} `.includes(` ${normalizeCaption(entityCaption)} `);
}

const CAPTION_CHAR = /[\p{L}\p{N} '’()-]/u;

/**
 * Captions are words, not notation. Allowed: Unicode letters and digits, spaces, apostrophes and
 * single internal hyphens. The caption of an entity may also carry one balanced parenthesised
 * group ("Birds (Movie)"). Returns what is wrong, or null.
 */
export function captionProblem(caption: string, kind: 'entity' | 'edge'): string | null {
  const bad = [...new Set([...caption].filter((char) => !CAPTION_CHAR.test(char)))];
  if (bad.length > 0) {
    return `contains characters a caption may not contain: ${bad.map((char) => JSON.stringify(char)).join(', ')}`;
  }
  if (kind === 'edge' && /[()]/.test(caption)) {
    return 'uses parentheses, which are only allowed in the caption of an entity, for disambiguation';
  }
  if (/^-|-\s|\s-|--|-$/.test(caption)) {
    return 'uses a hyphen as a leading, trailing, spaced or doubled character; a hyphen may only join two words, as in "self-reflection"';
  }
  if (kind === 'entity' && /[()]/.test(caption) && !/^[^()]*\([^()]+\)[^()]*$/.test(caption)) {
    return 'must use parentheses as one balanced non-empty group, as in "Birds (Movie)"';
  }
  if (!/[\p{L}\p{N}]/u.test(caption)) return 'needs at least one letter or digit';
  return null;
}
