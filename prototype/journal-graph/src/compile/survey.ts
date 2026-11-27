import { z } from 'zod';
import type { Chat } from './llm.ts';
import type { JournalFile } from './scan.ts';
import {
  consolidatePrompt,
  datePrompt,
  datesPrompt,
  surveyPrompt,
  SYSTEM_PROMPT,
} from './prompts.ts';
import { isValidDate } from './ids.ts';

export type DateDecision = {
  path: string;
  date: string | null;
  confidence: string;
  reason: string;
};

export type SurveyResult = {
  strategy: string;
  decisions: DateDecision[];
};

const StrategySchema = z.object({ strategy: z.string().min(20) });

const DatesSchema = z.object({
  dates: z
    .array(
      z.object({
        n: z.number(),
        date: z.string().nullable().default(null),
        confidence: z.string().default('medium'),
        reason: z.string().default(''),
      }),
    )
    .default([]),
});

const estimateTokens = (text: string): number => Math.ceil(text.length / 3.5);

const CHUNK_TOKEN_BUDGET = 55_000;

export function chunkFiles(files: JournalFile[]): JournalFile[][] {
  const chunks: JournalFile[][] = [];
  let current: JournalFile[] = [];
  let tokens = 0;
  for (const file of files) {
    const size = estimateTokens(file.content) + 20;
    if (current.length > 0 && tokens + size > CHUNK_TOKEN_BUDGET) {
      chunks.push(current);
      current = [];
      tokens = 0;
    }
    current.push(file);
    tokens += size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

export function normalizeDecision(item: {
  path: string;
  date: string | null;
  confidence: string;
  reason: string;
}): DateDecision {
  const valid = item.date && isValidDate(item.date) ? item.date : null;
  const reason =
    item.date && !valid
      ? `${item.reason} (invalid date "${item.date}" ignored)`.trim()
      : item.reason;
  return { path: item.path, date: valid, confidence: item.confidence, reason };
}

export async function surveyJournal(chat: Chat, files: JournalFile[]): Promise<SurveyResult> {
  const chunks = chunkFiles(files);
  const strategies: { index: number; text: string }[] = [];

  for (let index = 0; index < chunks.length; index++) {
    const chunk = chunks[index]!;
    const part = chunks.length > 1 ? { index: index + 1, total: chunks.length } : undefined;
    const result = await chat.json(
      {
        label: `survey ${index + 1}/${chunks.length}`,
        system: SYSTEM_PROMPT,
        user: surveyPrompt(chunk, part),
        maxTokens: 3000,
        temperature: 0.2,
      },
      StrategySchema,
    );
    strategies.push({ index: index + 1, text: result.strategy });
  }

  let strategy = strategies.map((part) => part.text).join('\n\n');
  if (strategies.length > 1) {
    const merged = await chat.json(
      {
        label: 'survey consolidate',
        system: SYSTEM_PROMPT,
        user: consolidatePrompt(strategies),
        maxTokens: 3000,
        temperature: 0.2,
      },
      StrategySchema,
    );
    strategy = merged.strategy;
  }

  const decisions: DateDecision[] = [];
  let offset = 0;
  for (let index = 0; index < chunks.length; index++) {
    const chunk = chunks[index]!;
    const result = await chat.json(
      {
        label: `dates ${index + 1}/${chunks.length}`,
        system: SYSTEM_PROMPT,
        user: datesPrompt({ strategy, files: chunk, offset }),
        maxTokens: 4000,
        temperature: 0.1,
      },
      DatesSchema,
    );
    for (const item of result.dates) {
      const file = chunk[item.n - 1 - offset];
      if (!file) continue;
      decisions.push(
        normalizeDecision({
          path: file.path,
          date: item.date,
          confidence: item.confidence,
          reason: item.reason,
        }),
      );
    }
    offset += chunk.length;
  }

  return { strategy, decisions };
}

/** Fallback for files the survey did not mention. */
export async function resolveSingleDate(
  chat: Chat,
  strategy: string,
  file: JournalFile,
): Promise<DateDecision> {
  const result = await chat.json(
    {
      label: `date ${file.path}`,
      system: SYSTEM_PROMPT,
      user: datePrompt(strategy, file),
      maxTokens: 400,
      temperature: 0.2,
    },
    z.object({
      date: z.string().nullable().default(null),
      confidence: z.string().default('medium'),
      reason: z.string().default(''),
    }),
  );
  return normalizeDecision({ path: file.path, ...result });
}
