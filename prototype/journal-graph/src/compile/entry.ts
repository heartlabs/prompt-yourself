/** Compiles one entry: its events, then the update of the read model in up to four rounds. */

import { startEntry } from '../graph/apply.ts';
import type { Compilation } from '../graph/apply.ts';
import { applyAnswer } from '../graph/check.ts';
import type { Outcome, Refusal } from '../graph/check.ts';
import { deriveEdges } from '../graph/derive.ts';
import { ChangesAnswer, EventsAnswer } from './answers.ts';
import { CancelCompile } from './llm.ts';
import type { Chat } from './llm.ts';
import type { Entry } from './output.ts';
import { eventsPrompt, furtherRoundPrompt, SYSTEM_PROMPT, updatePrompt } from './prompts.ts';
import type { UpdateInput } from './prompts.ts';
import type { EntryReport } from './report.ts';

const FURTHER_ROUNDS = 3;

export type EntryOptions = {
  chat: Chat;
  strategy: string;
  compilation: Compilation;
  entry: Entry;
  /** Collects over all entries, and holds the refusals also when the compilation is cancelled. */
  report: { outcomes: Outcome[]; refusals: Refusal[] };
  log: (message: string) => void;
};

export async function compileEntry(options: EntryOptions): Promise<EntryReport> {
  const { chat, strategy, compilation, entry, report, log } = options;
  const { graph } = compilation;
  const { date, path, content } = entry;
  const name = `${date} ${path}`;

  const { events } = await chat.json(
    {
      label: `events ${name}`,
      system: SYSTEM_PROMPT,
      user: eventsPrompt({ strategy, path, date, content }),
      maxTokens: 16000,
      temperature: 0.3,
    },
    EventsAnswer,
  );
  startEntry(compilation, date, events.map((event) => event.description));
  const created = compilation.eventIds.map((id) => graph.events.get(id)!);
  report.outcomes.push(
    ...created.map(({ id, description }) => ({ date, round: 0, code: 'event_created' as const, id, summary: description })),
  );

  const input = (): UpdateInput => ({
    strategy,
    path,
    date,
    content,
    events: created,
    readModel: {
      entities: [...graph.entities.values()],
      edges: [...deriveEdges(graph, compilation.log).values()],
    },
  });

  let answer = await chat.json(
    { label: `update ${name}`, system: SYSTEM_PROMPT, user: updatePrompt(input()), maxTokens: 16000, temperature: 0.3 },
    ChangesAnswer,
  );
  const accepted: Outcome[] = [];
  for (;;) {
    const { outcomes, refusals } = applyAnswer(compilation, answer);
    accepted.push(...outcomes);
    report.outcomes.push(...outcomes);
    report.refusals.push(...refusals);
    if (refusals.length === 0) {
      return { date, path, events: created.length, further_rounds: compilation.round };
    }
    if (compilation.round === FURTHER_ROUNDS) {
      const open = refusals.map(({ where, index, code, rule }) => `\n  [${where} #${index}] ${code}: ${rule}`).join('');
      throw new CancelCompile(
        `the entry ${name} still has ${refusals.length} refused change(s) after ${FURTHER_ROUNDS} further rounds:${open}`,
        refusals,
      );
    }
    compilation.round++;
    log(`  ${date} further round ${compilation.round}/${FURTHER_ROUNDS}: refused ${refusals.map(({ code }) => code).join(', ')}`);
    answer = await chat.json(
      {
        label: `update ${name}, further round ${compilation.round}`,
        system: SYSTEM_PROMPT,
        user: furtherRoundPrompt({ ...input(), round: compilation.round, rounds: FURTHER_ROUNDS, accepted, refusals }),
        maxTokens: 16000,
        temperature: 0.2,
      },
      ChangesAnswer,
    );
  }
}
