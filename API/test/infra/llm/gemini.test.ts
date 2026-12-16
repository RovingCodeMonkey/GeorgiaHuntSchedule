import { ApiError } from '@google/genai';
import type * as GenAiModule from '@google/genai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { LlmQuotaError, LlmUnavailableError } from '../../../src/domain/errors.js';
import { createLogger } from '../../../src/lib/logger.js';

const generateContent = vi.fn();

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof GenAiModule>();
  return {
    ...actual,
    GoogleGenAI: class {
      models = { generateContent };
    },
  };
});

const { GeminiProvider } = await import('../../../src/infra/llm/gemini.js');

const Schema = z.object({ ok: z.boolean() });
const REQ = { system: 'sys', parts: [{ type: 'text' as const, text: 'hi' }], schema: Schema };

function quota429(retryDelay?: string): ApiError {
  const details = retryDelay ? [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay }] : [];
  return new ApiError({
    status: 429,
    message: JSON.stringify({ error: { details } }),
  });
}

describe('GeminiProvider', () => {
  beforeEach(() => {
    generateContent.mockReset();
  });

  it('expires daily-quota exhaustion after its RetryInfo TTL and reuses the primary model', async () => {
    let nowMs = 1_000_000;
    const waits: number[] = [];
    const provider = new GeminiProvider({
      apiKey: 'test',
      models: ['m1', 'm2'],
      rpm: {},
      logger: createLogger('error'),
      now: () => nowMs,
      sleep: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    });

    generateContent
      .mockRejectedValueOnce(quota429('120s'))
      .mockResolvedValueOnce({ text: '{"ok":true}', candidates: [] })
      .mockResolvedValueOnce({ text: '{"ok":false}', candidates: [] })
      .mockResolvedValueOnce({ text: '{"ok":true}', candidates: [] });

    // m1 hits 120s quota -> rotates to m2
    expect(await provider.generateStructured(REQ)).toEqual({ data: { ok: true }, model: 'm2' });
    // Before 120s elapses, m1 stays skipped and m2 is called immediately
    nowMs += 60_000;
    expect(await provider.generateStructured(REQ)).toEqual({ data: { ok: false }, model: 'm2' });
    expect(generateContent).toHaveBeenCalledTimes(3);
    // Once 120s TTL expires, m1 is tried again
    nowMs += 61_000;
    expect(await provider.generateStructured(REQ)).toEqual({ data: { ok: true }, model: 'm1' });
    expect(waits).toEqual([]);
  });

  it('rotates after exhausting short-429 retries without sleeping on the final failed attempt', async () => {
    const waits: number[] = [];
    const provider = new GeminiProvider({
      apiKey: 'test',
      models: ['m1', 'm2'],
      rpm: {},
      logger: createLogger('error'),
      sleep: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    });

    generateContent
      .mockRejectedValueOnce(quota429('5s'))
      .mockRejectedValueOnce(quota429('5s'))
      .mockRejectedValueOnce(quota429('5s'))
      .mockResolvedValueOnce({ text: '{"ok":true}', candidates: [] });

    const res = await provider.generateStructured(REQ);
    expect(res).toEqual({ data: { ok: true }, model: 'm2' });
    // 3 attempts (0, 1, 2) on m1 -> sleeps only before attempts 1 and 2, rotates cleanly on attempt 2
    expect(waits).toEqual([5000, 5000]);
  });

  it('passes AbortSignal.timeout and treats timeouts as transient errors that rotate', async () => {
    const waits: number[] = [];
    const provider = new GeminiProvider({
      apiKey: 'test',
      models: ['m1', 'm2'],
      rpm: {},
      logger: createLogger('error'),
      requestTimeoutMs: 5000,
      sleep: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    });

    const timeout = new DOMException('Timed out', 'TimeoutError');
    generateContent
      .mockRejectedValueOnce(timeout)
      .mockRejectedValueOnce(timeout)
      .mockRejectedValueOnce(timeout)
      .mockResolvedValueOnce({ text: '{"ok":true}', candidates: [] });

    const res = await provider.generateStructured(REQ);
    expect(res).toEqual({ data: { ok: true }, model: 'm2' });
    expect(waits).toHaveLength(2);
    const firstCall = generateContent.mock.calls[0]?.[0] as
      | { config?: { abortSignal?: AbortSignal } }
      | undefined;
    expect(firstCall?.config?.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it('throws LlmQuotaError when all models are exhausted and LlmUnavailableError otherwise', async () => {
    const provider = new GeminiProvider({
      apiKey: 'test',
      models: ['m1', 'm2'],
      rpm: {},
      logger: createLogger('error'),
      sleep: () => Promise.resolve(),
    });

    generateContent.mockRejectedValueOnce(quota429('300s')).mockRejectedValueOnce(quota429('180s'));
    await expect(provider.generateStructured(REQ)).rejects.toThrow(LlmQuotaError);

    const provider2 = new GeminiProvider({
      apiKey: 'test',
      models: ['m1'],
      rpm: {},
      logger: createLogger('error'),
      sleep: () => Promise.resolve(),
    });
    generateContent.mockRejectedValue(new DOMException('Timed out', 'TimeoutError'));
    await expect(provider2.generateStructured(REQ)).rejects.toThrow(LlmUnavailableError);
  });
});
