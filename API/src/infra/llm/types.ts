import type { z } from 'zod';

export type ContentPart =
  { readonly type: 'text'; readonly text: string } | { readonly type: 'pdf'; readonly data: Uint8Array };

export interface StructuredRequest<S extends z.ZodType> {
  readonly system: string;
  /** Ordered user-message parts (text labels interleaved with PDF documents). */
  readonly parts: readonly ContentPart[];
  readonly schema: S;
}

export interface StructuredResult<T> {
  readonly data: T;
  /** The model that actually answered (after any rotation). */
  readonly model: string;
}

export interface LlmProvider {
  readonly name: string;
  /**
   * Calls the model with a JSON-schema constrained response and validates it with Zod.
   * @throws LlmQuotaError | LlmUnavailableError | LlmOutputError | TruncatedOutputError
   */
  generateStructured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResult<z.infer<S>>>;
}
