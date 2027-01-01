/**
 * The shapes the compile agent answers in. An answer that does not fit is malformed and retried.
 * Keys that no shape knows stay in the changes, so that the compiler can refuse them by name.
 */

import { z } from 'zod';
import { tidy } from '../graph/captions.ts';

const eventIds = z.array(z.string()).optional();
const expectation = {
  expectation: z.enum(['durable', 'temporary', 'none']).nullish(),
  until: z.string().nullish(),
};

export const ChangesAnswer = z.looseObject({
  new_entities: z
    .array(z.looseObject({ caption: z.string(), description: z.string().optional(), event_ids: eventIds }))
    .default([]),
  changed_entities: z
    .array(
      z.looseObject({
        id: z.string(),
        reason: z.string().optional(),
        caption: z.string().optional(),
        description: z.string().optional(),
        event_ids: eventIds,
      }),
    )
    .default([]),
  new_edges: z
    .array(
      z.looseObject({
        from: z.string(),
        to: z.string(),
        caption: z.string(),
        bidirectional: z.boolean().optional(),
        ...expectation,
        event_ids: eventIds,
      }),
    )
    .default([]),
  asserted_edges: z
    .array(z.looseObject({ id: z.string(), ...expectation, event_ids: eventIds }))
    .default([]),
  end_edges: z
    .array(z.looseObject({ id: z.string(), reason: z.string().optional(), event_ids: eventIds }))
    .default([]),
  revive_edges: z
    .array(z.looseObject({ id: z.string(), ...expectation, event_ids: eventIds }))
    .default([]),
});

/** An entry may hold no event, but an event without a description is malformed. */
export const EventsAnswer = z.strictObject({
  events: z.array(z.strictObject({ description: z.string().transform(tidy).pipe(z.string().min(1)) })),
});

export const StrategyAnswer = z.object({ strategy: z.string().min(20) });

const date = {
  date: z.string().nullable().default(null),
  confidence: z.string().default('medium'),
  reason: z.string().default(''),
};

export const DateAnswer = z.object(date);

export const DatesAnswer = z.object({
  dates: z.array(z.object({ n: z.number(), ...date })).default([]),
});
