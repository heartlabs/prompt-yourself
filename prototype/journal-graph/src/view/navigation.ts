/**
 * Where the human is, and the path that led there. Every step becomes an entry of the browser's
 * history, so that its back button and the one in the app walk the same way.
 */

export type Place = {
  /** The path of the breadcrumbs. The last id is the selected node or edge. */
  trail: string[];
  /** How many steps led here, so how often one can go back. */
  depth: number;
};

export const START: Place = { trail: [], depth: 0 };

export function selectedId({ trail }: Place): string | null {
  return trail.at(-1) ?? null;
}

/** Selecting a node in the left pane: the path starts again. */
export function pick(place: Place, id: string): Place {
  return { trail: [id], depth: place.depth + 1 };
}

/** Navigation in the graph or in the details: the path goes on. */
export function walk(place: Place, id: string): Place {
  return { trail: [...place.trail, id], depth: place.depth + 1 };
}

/** A click on a breadcrumb: the path ends there. */
export function jump(place: Place, position: number): Place {
  return { trail: place.trail.slice(0, position + 1), depth: place.depth + 1 };
}

export function clear(place: Place): Place {
  return { trail: [], depth: place.depth + 1 };
}

export function canGoBack({ depth }: Place): boolean {
  return depth > 0;
}

/** The place in an entry of the browser's history. Any other entry is the start. */
export function placeFrom(state: unknown): Place {
  const { trail, depth } = (state ?? {}) as Partial<Place>;
  return Array.isArray(trail) && typeof depth === 'number' ? { trail, depth } : START;
}
