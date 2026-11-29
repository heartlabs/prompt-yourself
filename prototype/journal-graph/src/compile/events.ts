import { z } from 'zod';
import type { Chat } from './llm.ts';
import { SYSTEM_PROMPT, eventsPrompt } from './prompts.ts';

const EventsSchema = z.object({
  events: z
    .array(z.object({ description: z.string().min(1) }))
    .default([]),
});

export async function extractEvents(options: {
  chat: Chat;
  strategy: string;
  path: string;
  date: string;
  content: string;
}): Promise<string[]> {
  const result = await options.chat.json(
    {
      label: `events ${options.date} ${options.path}`,
      system: SYSTEM_PROMPT,
      user: eventsPrompt(options),
      maxTokens: 16000,
      temperature: 0.3,
    },
    EventsSchema,
  );
  return result.events.map((event) => event.description);
}
