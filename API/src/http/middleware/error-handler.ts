import type { Context, ErrorHandler, NotFoundHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { AppError, ExportStoppedError, LlmQuotaError, RateLimitedError } from '../../domain/errors.js';
import type { AppEnv } from '../types.js';

export interface ErrorBody {
  readonly error: { readonly code: string; readonly message: string; readonly requestId?: string };
}

const body = (c: Context<AppEnv>, code: string, message: string): ErrorBody => ({
  error: { code, message, requestId: c.get('requestId') },
});

/** Single place where errors become HTTP responses. */
export const errorHandler: ErrorHandler<AppEnv> = (err, c) => {
  if (err instanceof AppError) {
    const cancelled = err instanceof ExportStoppedError && err.cancelled;
    if (err.status >= 500 && !cancelled) c.var.log.error('request failed', { code: err.code, error: err });
    if ((err instanceof LlmQuotaError || err instanceof RateLimitedError) && err.retryAfterSeconds !== null) {
      c.header('Retry-After', String(Math.ceil(err.retryAfterSeconds)));
    }
    return c.json(body(c, err.code, err.message), err.status);
  }
  if (err instanceof HTTPException) {
    return c.json(body(c, 'HTTP_ERROR', err.message || 'Request failed'), err.status);
  }
  c.var.log.error('unhandled error', { error: err });
  return c.json(body(c, 'INTERNAL_ERROR', 'Internal Server Error'), 500);
};

export const notFoundHandler: NotFoundHandler<AppEnv> = (c) =>
  c.json(body(c, 'NOT_FOUND', `No route for ${c.req.method} ${c.req.path}`), 404);
