import type { AppConfig } from '../../config/env.js';
import { ConfigError } from '../../domain/errors.js';
import type { Logger } from '../../lib/logger.js';
import { GeminiProvider } from './gemini.js';
import type { LlmProvider } from './types.js';

export type { ContentPart, LlmProvider, StructuredRequest, StructuredResult } from './types.js';

/** Returns null when no LLM is configured (parser-only mode). */
export function createLlmProvider(config: Pick<AppConfig, 'llm'>, logger: Logger): LlmProvider | null {
  const { llm } = config;
  switch (llm.provider) {
    case 'none':
      return null;
    case 'gemini':
      return new GeminiProvider({
        apiKey: llm.apiKey,
        models: llm.models,
        rpm: llm.rpm,
        logger: logger.child({ component: 'gemini' }),
      });
  }
}

/**
 * For extraction commands: the configured LLM, or null when LLM_PROVIDER=none. A missing
 * GEMINI_API_KEY is an error here, so a booklet is never extracted without gap filling by accident.
 */
export function requireLlmProvider(config: AppConfig, logger: Logger): LlmProvider | null {
  if (config.llm.provider === 'none' && config.llm.missingKey) {
    throw new ConfigError(
      'GEMINI_API_KEY is not set. Add it to API/.env (see .env.example), or pass --no-llm to use the parser alone.',
    );
  }
  return createLlmProvider(config, logger);
}
