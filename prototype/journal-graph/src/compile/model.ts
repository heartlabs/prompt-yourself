import { z } from 'zod';
import type { Chat } from './llm.ts';
import { SYSTEM_PROMPT, modelPrompt, repairPrompt } from './prompts.ts';
import type { EdgeNode, EntityNode, EventNode } from './graph.ts';
import type { EdgeView } from './state.ts';
import type { Outcome, Refusal } from './apply.ts';

/**
 * Nothing is coerced here: captions and descriptions are allowed to be empty so
 * the compiler can refuse them with a reason instead of losing the whole batch
 * to a schema error. `description` absent means "no change"; `""` is a refusal.
 */
export const MutationsSchema = z.object({
  entities: z
    .array(
      z.object({
        id: z.string().optional(),
        caption: z.string(),
        description: z.string().optional(),
        event_ids: z.array(z.string()).optional(),
      }),
    )
    .default([]),
  edges: z
    .array(
      z.object({
        id: z.string().optional(),
        from: z.string(),
        to: z.string(),
        caption: z.string(),
        bidirectional: z.boolean().optional(),
        expectation: z.enum(['durable', 'temporary']).nullish(),
        expiry: z.string().nullish(),
        event_ids: z.array(z.string()).optional(),
      }),
    )
    .default([]),
  end_edges: z
    .array(
      z.object({
        id: z.string(),
        reason: z.string().optional(),
        event_ids: z.array(z.string()).optional(),
      }),
    )
    .default([]),
  revive_edges: z
    .array(
      z.object({
        id: z.string(),
        event_ids: z.array(z.string()).optional(),
      }),
    )
    .default([]),
  /** v1 name for `end_edges`; accepted so an old habit is not silently dropped. */
  retire_edges: z
    .array(
      z.object({
        id: z.string(),
        reason: z.string().optional(),
        event_ids: z.array(z.string()).optional(),
      }),
    )
    .default([]),
});

export type Mutations = z.infer<typeof MutationsSchema>;

/** Collapse the legacy key into its current name before anything reads the batch. */
function normalizeMutations(mutations: Mutations): Mutations {
  if (mutations.retire_edges.length === 0) return mutations;
  return { ...mutations, end_edges: [...mutations.end_edges, ...mutations.retire_edges], retire_edges: [] };
}

export type PromptCatalog = {
  entities: EntityNode[];
  /** Every entity↔entity edge, ended ones included, with derived status and counts. */
  edges: EdgeView[];
};

export type ModelCallOptions = {
  chat: Chat;
  strategy: string;
  path: string;
  date: string;
  content: string;
  events: EventNode[];
  catalog: PromptCatalog;
};

export async function planMutations(options: ModelCallOptions): Promise<Mutations> {
  return normalizeMutations(await options.chat.json(
    {
      label: `model ${options.date} ${options.path}`,
      system: SYSTEM_PROMPT,
      user: modelPrompt(options),
      maxTokens: 16000,
      temperature: 0.3,
    },
    MutationsSchema,
  ));
}

export async function planRepair(
  options: ModelCallOptions & { round: number; accepted: Outcome[]; refusals: Refusal[] },
): Promise<Mutations> {
  return options.chat.json(
    {
      label: `repair r${options.round} ${options.date} ${options.path}`,
      system: SYSTEM_PROMPT,
      user: repairPrompt(options),
      maxTokens: 16000,
      temperature: 0.2,
    },
    MutationsSchema,
  );
}
