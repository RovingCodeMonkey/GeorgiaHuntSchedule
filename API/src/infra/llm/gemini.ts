import { ApiError, FinishReason, GoogleGenAI, type Part } from '@google/genai';
import type { z } from 'zod';
import { MAX_TRANSIENT_RETRIES, QUOTA_EXHAUSTED_THRESHOLD_SECONDS } from '../../config/defaults.js';
import { LlmOutputError, LlmQuotaError, LlmUnavailableError, TruncatedOutputError } from '../../domain/errors.js';
import type { Logger } from '../../lib/logger.js';
import { toProviderJsonSchema } from './json-schema.js';
import { RateLimiter } from '../rate-limiter.js';
import type { ContentPart, LlmProvider, StructuredRequest, StructuredResult } from './types.js';

const TRANSIENT_STATUS: ReadonlySet<number> = new Set([408, 500, 502, 503, 504]);

export interface GeminiProviderOptions {
  readonly apiKey: string;
  /** Rotation order; the first model with quota left is used. */
  readonly models: readonly string[];
  readonly rpm: Readonly<Record<string, number>>;
  readonly logger: Logger;
}

/**
 * Gemini (AI Studio API key) provider with model rotation:
 * - daily-quota 429s mark a model exhausted for the life of the process (never retried);
 * - short 429s wait the server-suggested delay;
 * - transient 5xx errors retry a bounded number of times, then rotate.
 */
export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini';
  private readonly client: GoogleGenAI;
  private readonly limiter: RateLimiter;
  private readonly exhausted = new Map<string, number | null>();

  constructor(private readonly opts: GeminiProviderOptions) {
    this.client = new GoogleGenAI({ apiKey: opts.apiKey });
    this.limiter = new RateLimiter(opts.rpm);
  }

  async generateStructured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResult<z.infer<S>>> {
    const responseJsonSchema = toProviderJsonSchema(req.schema);
    const parts = req.parts.map(toGeminiPart);
    let lastError: unknown;

    for (const model of this.opts.models) {
      if (this.exhausted.has(model)) continue;
      const log = this.opts.logger.child({ model });

      for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
        await this.limiter.acquire(model);
        try {
          const response = await this.client.models.generateContent({
            model,
            contents: [{ role: 'user', parts }],
            config: {
              systemInstruction: req.system,
              responseMimeType: 'application/json',
              responseJsonSchema,
              temperature: 0,
            },
          });
          if (response.candidates?.[0]?.finishReason === FinishReason.MAX_TOKENS) {
            throw new TruncatedOutputError(`Output truncated by ${model} (MAX_TOKENS)`);
          }
          return { data: parseAndValidate(req.schema, response.text), model };
        } catch (err) {
          lastError = err;
          if (err instanceof TruncatedOutputError) throw err;

          if (err instanceof ApiError && err.status === 429) {
            const retryAfter = parseRetryDelaySeconds(err);
            if (retryAfter === null || retryAfter > QUOTA_EXHAUSTED_THRESHOLD_SECONDS) {
              this.exhausted.set(model, retryAfter);
              log.warn('model quota exhausted; rotating', { retryAfterSeconds: retryAfter });
              break;
            }
            log.warn('rate limited; waiting', { retryAfterSeconds: retryAfter });
            await sleep(retryAfter * 1000);
            continue;
          }

          const transient =
            (err instanceof ApiError && TRANSIENT_STATUS.has(err.status)) || err instanceof LlmOutputError;
          if (!transient) throw err;
          if (attempt === MAX_TRANSIENT_RETRIES) {
            log.warn('transient failures exhausted retries; rotating', { error: describe(err) });
            break;
          }
          const delayMs = 2000 * 2 ** attempt + Math.random() * 1000;
          log.warn('transient failure; retrying', {
            attempt: attempt + 1,
            delayMs: Math.round(delayMs),
            error: describe(err),
          });
          await sleep(delayMs);
        }
      }
    }

    if (this.opts.models.every((m) => this.exhausted.has(m))) {
      const waits = [...this.exhausted.values()].filter((s): s is number => s !== null);
      const retryAfter = waits.length > 0 ? Math.min(...waits) : null;
      throw new LlmQuotaError(
        `Quota exhausted for all Gemini models (${this.opts.models.join(', ')})` +
          (retryAfter === null ? '' : `; retry in ~${Math.ceil(retryAfter / 60)} min`),
        retryAfter,
        { cause: lastError },
      );
    }
    if (lastError instanceof LlmOutputError) throw lastError;
    throw new LlmUnavailableError(`All Gemini models failed: ${describe(lastError)}`, { cause: lastError });
  }
}

function toGeminiPart(part: ContentPart): Part {
  if (part.type === 'text') return { text: part.text };
  return { inlineData: { mimeType: 'application/pdf', data: Buffer.from(part.data).toString('base64') } };
}

function parseAndValidate<S extends z.ZodType>(schema: S, raw: string | undefined): z.infer<S> {
  if (!raw) throw new LlmOutputError('Empty response', raw);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    throw new LlmOutputError('Model returned invalid JSON', raw, { cause: err });
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new LlmOutputError(`Model output failed schema validation: ${result.error.message.slice(0, 500)}`, raw);
  }
  return result.data;
}

/** Reads google.rpc.RetryInfo.retryDelay (e.g. "17068s") from an ApiError body. */
export function parseRetryDelaySeconds(err: ApiError): number | null {
  try {
    const body = JSON.parse(err.message) as { error?: { details?: { '@type'?: string; retryDelay?: string }[] } };
    const info = body.error?.details?.find((d) => d['@type']?.endsWith('RetryInfo'));
    const match = info?.retryDelay ? /^([\d.]+)s$/.exec(info.retryDelay) : null;
    return match?.[1] ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

function describe(err: unknown): string {
  if (err instanceof ApiError) return `${err.status}: ${err.message.slice(0, 200)}`;
  if (err instanceof Error) return err.message.slice(0, 200);
  return String(err);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
