import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ZodType } from 'zod';

export class AbortCompile extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AbortCompile';
  }
}

class RetryableTransport extends Error {}

/**
 * A truncated answer is unusable by definition, never a shape error to guess at.
 * Returns the error message when the provider stopped at the token limit.
 */
export function truncationMessage(options: {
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
  maxTokens?: number;
  temperature?: number;
};

const BASE_URL = 'https://api.deepseek.com';
const REQUEST_TIMEOUT_MS = 300_000;
const RETRY_LIMIT = 10;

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
  log?: (message: string) => void;
};

export class ChatClient {
  apiKey: string;
  model: string;
  cacheDir: string;
  useCache: boolean;
  stats: LlmStats = { calls: 0, cached: 0, retries: 0, promptTokens: 0, completionTokens: 0 };
  log: (message: string) => void;

  constructor(options: ChatOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.cacheDir = options.cacheDir ?? '';
    this.useCache = options.useCache ?? false;
    this.log = options.log ?? (() => {});
  }

  async json<T>(call: LlmCall, schema: ZodType<T>): Promise<T> {
    let feedback = '';
    let lastError = '';

    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt > 1) this.spendRetry(call.label, lastError);

      const user = feedback
        ? `${call.user}\n\n## CORRECTION\nThe previous answer was rejected: ${feedback}\nReturn only the corrected JSON object.`
        : call.user;

      const maxTokens = call.maxTokens ?? 4000;
      const temperature = call.temperature ?? 0.3;
      const cacheKey = this.cacheKey(call.system, user, maxTokens, temperature);

      if (this.useCache) {
        const cached = await this.readCache(cacheKey);
        if (cached) {
          const cachedResult = validate(cached, schema);
          if (cachedResult.ok) {
            this.stats.cached++;
            return cachedResult.value;
          }
        }
      }

      let content: string;
      try {
        content = await this.request(call, user, attempt);
      } catch (error) {
        lastError = (error as Error).message;
        if (error instanceof RetryableTransport) continue;
        throw error;
      }

      if (!content.trim()) {
        lastError = 'the response was empty (JSON mode produced no content)';
        continue;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(content);
      } catch {
        lastError = 'the response was not valid JSON';
        continue;
      }

      const result = schema.safeParse(parsed);
      if (!result.success) {
        lastError = zodMessage(result.error);
        continue;
      }
      if (this.useCache) await this.writeCache(cacheKey, content);
      return result.data;
    }

    throw new AbortCompile(
      `LLM call "${call.label}" failed twice in a row: ${lastError}. Aborting before burning more tokens.`,
    );
  }

  spendRetry(label: string, reason: string): void {
    this.stats.retries++;
    this.log(`  retry ${this.stats.retries}/${RETRY_LIMIT} (${label}): ${reason}`);
    if (this.stats.retries > RETRY_LIMIT) {
      throw new AbortCompile(
        `Retry budget of ${RETRY_LIMIT} exhausted at "${label}" (last reason: ${reason}). Aborting compilation.`,
      );
    }
  }

  private cacheKey(system: string, user: string, maxTokens: number, temperature: number): string {
    const hash = createHash('sha256')
      .update(this.model)
      .update('\u0000')
      .update(system)
      .update('\u0000')
      .update(user)
      .update('\u0000')
      .update(String(maxTokens))
      .update('\u0000')
      .update(String(temperature))
      .digest('hex');
    return hash;
  }

  private async request(call: LlmCall, user: string, attempt: number): Promise<string> {
    const maxTokens = call.maxTokens ?? 4000;
    const temperature = call.temperature ?? 0.3;
    const body = {
      model: this.model,
      messages: [
        { role: 'system', content: call.system },
        { role: 'user', content: user },
      ],
      response_format: { type: 'json_object' },
      thinking: { type: 'disabled' },
      max_tokens: maxTokens,
      temperature,
      stream: false,
    };

    let response: Response;
    try {
      response = await fetch(`${BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      await sleep(attempt === 1 ? 1000 : 4000);
      throw new RetryableTransport(`network error: ${(error as Error).message}`);
    }

    this.stats.calls++;

    if (!response.ok) {
      const text = await response.text();
      if (response.status === 401 || response.status === 402) {
        throw new AbortCompile(
          `DeepSeek rejected the request (${response.status}): ${text.slice(0, 400)}`,
        );
      }
      if (response.status === 429 || response.status >= 500) {
        await sleep(attempt === 1 ? 1000 : 4000);
        throw new RetryableTransport(`HTTP ${response.status}: ${text.slice(0, 300)}`);
      }
      throw new AbortCompile(`DeepSeek request failed (${response.status}): ${text.slice(0, 400)}`);
    }

    const payload = (await response.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    this.stats.promptTokens += payload.usage?.prompt_tokens ?? 0;
    this.stats.completionTokens += payload.usage?.completion_tokens ?? 0;

    const choice = payload.choices?.[0];
    const content = choice?.message?.content ?? '';
    // A truncated answer is not "a model that wrote something odd": it is unusable by
    // definition, and silently validating it hides the real cause. Fail with a name.
    const truncated = truncationMessage({
      finishReason: choice?.finish_reason,
      maxTokens,
      completionTokens: payload.usage?.completion_tokens,
      label: call.label,
    });
    if (truncated) throw new AbortCompile(truncated);

    return content;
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

function validate<T>(
  content: string,
  schema: ZodType<T>,
): { ok: true; value: T } | { ok: false } {
  if (!content.trim()) return { ok: false };
  try {
    const parsed = schema.safeParse(JSON.parse(content));
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}

function zodMessage(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  return error.issues
    .slice(0, 6)
    .map((issue) => `${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Minimal interface the pipeline depends on; tests inject a fake. */
export type Chat = {
  model: string;
  stats: LlmStats;
  json<T>(call: LlmCall, schema: ZodType<T>): Promise<T>;
};
