/** What a compilation reports about itself. */

import type { Outcome, Refusal } from '../graph/check.ts';
import type { LlmStats } from './llm.ts';

export type EntryReport = {
  date: string;
  path: string;
  events: number;
  /** Rounds after the first attempt, 0 to 3. */
  further_rounds: number;
};

export type CompileReport = {
  started_at: string;
  finished_at: string;
  duration_ms: number;
  model: string;
  journal_dir: string;
  files_scanned: number;
  counts: {
    events: number;
    entities: number;
    /** Edges between entities. */
    edges: number;
    ended_edges: number;
    revivals: number;
    event_edges: number;
  };
  llm: LlmStats;
  dates: { path: string; date: string; confidence: string; reason: string }[];
  skipped: { path: string; reason: string }[];
  duplicate_dates: { date: string; kept: string; skipped: string }[];
  entries: EntryReport[];
  /** The outcome of every accepted change. */
  outcomes: Outcome[];
  /** Every refusal, also the ones a further round fixed. */
  refusals: Refusal[];
  /** Why the compilation was cancelled, with the refusals that were still open. */
  cancelled?: { reason: string; open: Refusal[] };
};
