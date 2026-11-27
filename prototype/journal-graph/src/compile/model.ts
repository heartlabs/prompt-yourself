import { z } from 'zod';
import type { Chat } from './llm.ts';
import { SYSTEM_PROMPT, modelPrompt, repairPrompt } from './prompts.ts';
import type { EdgeNode, EntityNode, EventNode } from './graph.ts';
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
        event_ids: z.array(z.string()).optional(),
      }),
    )
    .default([]),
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

export type PromptCatalog = {
  entities: EntityNode[];
  edges: EdgeNode[];
  retiredEdgeCount: number;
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
  return options.chat.json(
    {
      label: `model ${options.date} ${options.path}`,
      system: SYSTEM_PROMPT,
      user: modelPrompt(options),
      maxTokens: 8000,
      temperature: 0.3,
    },
    MutationsSchema,
  );
}

export async function planRepair(
  options: ModelCallOptions & { round: number; accepted: Outcome[]; refusals: Refusal[] },
): Promise<Mutations> {
  return options.chat.json(
    {
      label: `repair r${options.round} ${options.date} ${options.path}`,
      system: SYSTEM_PROMPT,
      user: repairPrompt(options),
      maxTokens: 8000,
      temperature: 0.2,
    },
    MutationsSchema,
  );
}
