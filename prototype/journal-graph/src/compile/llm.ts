import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ZodType } from 'zod';
import type { Refusal } from '../graph/check.ts';

/** Cancels the compilation with an error. */
export class CancelCompile extends Error {
  /** The refusals that were still open, when they are the reason. */
  open: Refusal[];
  constructor(message: string, open: Refusal[] = []) {
    super(message);
    this.name = 'CancelCompile';
    this.open = open;
  }
}

class RetryableTransport extends Error {}

/** The error message when the provider stopped at the token limit, or null. */
function truncationMessage(options: {
  finishReason: string | undefined;
  maxTokens: number;
  completionTokens: number | undefined;
  label: string;
}): string | null {
  if (options.finishReason !== 'length') return null;
  return (
    `LLM call "${options.label}" hit max_tokens=${options.maxTokens} and the answer was truncated ` +
    `(${options.completionTokens ?? '?'} completion tokens). Truncated output is discarded, not retried: ` +
    `raise maxTokens for this call or send less input.`
  );
}

export type LlmStats = {
  calls: number;
  cached: number;
  retries: number;
  promptTokens: number;
  completionTokens: number;
};

export type LlmCall = {
  label: string;
  system: string;
  user: string;
  maxTokens: number;
  temperature: number;
};

const BASE_URL = 'https://api.deepseek.com';
const REQUEST_TIMEOUT_MS = 300_000;
/** Retries of a whole compilation, not of one call. */
export const RETRY_BUDGET = 10;

export function loadEnvFiles(cwd = process.cwd()): void {
  for (const name of ['.env.local', '.env']) {
    let raw = '';
    try {
      raw = readFileSync(join(cwd, name), 'utf8');
    } catch {
      continue;
    }
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key && process.env[key] === undefined) process.env[key] = value;
    }
  }
}

export type ChatOptions = {
  apiKey: string;
  model: string;
  cacheDir?: string;
  useCache?: boolean;
  /** Where malformed answers are kept, to find out what went wrong. */
  malformedDir?: string;
  log?: (message: string) => void;
  /** Tests answer in place of the network, and do not wait. */
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

export class ChatClient implements Chat {
  model: string;
  private apiKey: string;
  private cacheDir: string;
  private useCache: boolean;
  private malformedDir: string | undefined;
  private fetch: typeof fetch;
  private sleep: (ms: number) => Promise<void>;
  stats: LlmStats = { calls: 0, cached: 0, retries: 0, promptTokens: 0, completionTokens: 0 };
  private log: (message: string) => void;

  constructor(options: ChatOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.cacheDir = options.cacheDir ?? '';
    this.useCache = options.useCache ?? false;
    this.malformedDir = options.malformedDir;
    this.log = options.log ?? (() => {});
    this.fetch = options.fetch ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** Asks until the answer has the shape of the schema, or the retry budget is exceeded. */
  async json<T>(call: LlmCall, schema: ZodType<T>): Promise<T> {
    const cacheKey = this.cacheKey(call);
    if (this.useCache) {
      const cached = await this.readCache(cacheKey);
      const result = cached === null ? null : read(cached, schema);
      if (result?.ok) {
        this.stats.cached++;
        return result.value;
      }
    }

    for (let attempt = 1; ; attempt++) {
      let problem: string;
      try {
        const content = await this.request(call, attempt);
        const result = read(content, schema);
        if (result.ok) {
          if (this.useCache) await this.writeCache(cacheKey, content);
          return result.value;
        }
        problem = result.problem + (await this.keepMalformed(call.label, result.problem, content));
      } catch (error) {
        if (!(error instanceof RetryableTransport)) throw error;
        problem = error.message;
      }
      this.spendRetry(call.label, problem);
    }
  }

  private spendRetry(label: string, reason: string): void {
    if (this.stats.retries >= RETRY_BUDGET) {
      throw new CancelCompile(
        `the retry budget of ${RETRY_BUDGET} is exceeded at "${label}" (last reason: ${reason})`,
      );
    }
    this.stats.retries++;
    this.log(`  retry ${this.stats.retries}/${RETRY_BUDGET} (${label}): ${reason}`);
  }

  private cacheKey(call: LlmCall): string {
    const parts = [this.model, call.system, call.user, call.maxTokens, call.temperature];
    return createHash('sha256').update(parts.join('\u0000')).digest('hex');
  }

  private async request(call: LlmCall, attempt: number): Promise<string> {
    const body = {
      model: this.model,
      messages: [
        { role: 'system', content: call.system },
        { role: 'user', content: call.user },
      ],
      response_format: { type: 'json_object' },
      thinking: { type: 'disabled' },
      max_tokens: call.maxTokens,
      temperature: call.temperature,
      stream: false,
    };

    // The timeout also holds while the body is read, so reading it can fail like the request.
    let response: Response;
    let text: string;
    try {
      response = await this.fetch(`${BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      text = await response.text();
    } catch (error) {
      await this.sleep(attempt === 1 ? 1000 : 4000);
      throw new RetryableTransport(`network error: ${(error as Error).message}`);
    }

    this.stats.calls++;

    if (!response.ok) {
      if (response.status === 401 || response.status === 402) {
        throw new CancelCompile(
          `DeepSeek rejected the request (${response.status}): ${text.slice(0, 400)}`,
        );
      }
      if (response.status === 429 || response.status >= 500) {
        await this.sleep(attempt === 1 ? 1000 : 4000);
        throw new RetryableTransport(`HTTP ${response.status}: ${text.slice(0, 300)}`);
      }
      throw new CancelCompile(`DeepSeek request failed (${response.status}): ${text.slice(0, 400)}`);
    }

    const payload = JSON.parse(text) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    this.stats.promptTokens += payload.usage?.prompt_tokens ?? 0;
    this.stats.completionTokens += payload.usage?.completion_tokens ?? 0;

    const choice = payload.choices?.[0];
    const content = choice?.message?.content ?? '';
    // A retry would be truncated at the same place, so this never spends the retry budget.
    const truncated = truncationMessage({
      finishReason: choice?.finish_reason,
      maxTokens: call.maxTokens,
      completionTokens: payload.usage?.completion_tokens,
      label: call.label,
    });
    if (truncated) throw new CancelCompile(truncated);

    return content;
  }

  /** Writes the answer to the next free `<n>.json`. Returns the addition to the log line. */
  private async keepMalformed(label: string, reason: string, answer: string): Promise<string> {
    if (!this.malformedDir) return '';
    await mkdir(this.malformedDir, { recursive: true });
    const numbers = (await readdir(this.malformedDir)).map((name) => Number.parseInt(name, 10) || 0);
    const file = join(this.malformedDir, `${Math.max(0, ...numbers) + 1}.json`);
    await writeFile(file, JSON.stringify({ label, reason, answer }, null, 2));
    return ` (answer kept in ${file})`;
  }

  private async readCache(key: string): Promise<string | null> {
    try {
      const cached = JSON.parse(await readFile(join(this.cacheDir, `${key}.json`), 'utf8')) as {
        content: string;
      };
      return cached.content || null;
    } catch {
      return null;
    }
  }

  private async writeCache(key: string, content: string): Promise<void> {
    await mkdir(this.cacheDir, { recursive: true });
    await writeFile(
      join(this.cacheDir, `${key}.json`),
      JSON.stringify({ content, at: new Date().toISOString() }),
    );
  }
}

function read<T>(
  content: string,
  schema: ZodType<T>,
): { ok: true; value: T } | { ok: false; problem: string } {
  if (!content.trim()) return { ok: false, problem: 'the response was empty' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    return { ok: false, problem: `the response was not valid JSON: ${(error as Error).message}` };
  }
  const result = schema.safeParse(parsed);
  return result.success
    ? { ok: true, value: result.data }
    : { ok: false, problem: zodMessage(result.error) };
}

function zodMessage(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  return error.issues
    .slice(0, 6)
    .map((issue) => `${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
}

/** What the compiler needs of an LLM. Tests pass a fake. */
export type Chat = {
  model: string;
  stats: LlmStats;
  json<T>(call: LlmCall, schema: ZodType<T>): Promise<T>;
};
