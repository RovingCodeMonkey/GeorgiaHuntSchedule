/**
 * Typed application errors. Services throw these; only the HTTP layer maps
 * them to status codes (see http/middleware/error-handler.ts).
 */

export type ErrorCode =
  | 'CONFIG_INVALID'
  | 'VALIDATION_FAILED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'MFA_REQUIRED'
  | 'MFA_STEP_UP'
  | 'SESSION_EXPIRED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'ALREADY_UPLOADED'
  | 'RATE_LIMITED'
  | 'EXPORT_STOPPED'
  | 'JOB_STOPPED'
  | 'PDF_INVALID'
  | 'PLAN_FAILED'
  | 'LLM_QUOTA_EXHAUSTED'
  | 'LLM_UNAVAILABLE'
  | 'LLM_OUTPUT_INVALID'
  | 'LLM_OUTPUT_TRUNCATED'
  | 'UPSTREAM_FAILED';

export abstract class AppError extends Error {
  abstract readonly code: ErrorCode;
  abstract readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 502 | 503;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ConfigError extends AppError {
  readonly code = 'CONFIG_INVALID';
  readonly status = 500;
}

export class ValidationError extends AppError {
  readonly code = 'VALIDATION_FAILED';
  readonly status = 400;
}

/** No signed-in session (or a wrong credential). */
export class UnauthorizedError extends AppError {
  readonly code = 'UNAUTHORIZED';
  readonly status = 401;
}

/** Signed in, but the session is too old for this area; sign in again. */
export class SessionExpiredError extends AppError {
  readonly code = 'SESSION_EXPIRED';
  readonly status = 401;
}

/** Signed in, but the user's roles don't grant the permission. */
export class ForbiddenError extends AppError {
  readonly code = 'FORBIDDEN';
  readonly status = 403;
}

/** The area requires multi-factor authentication (an authenticator app), not yet set up. */
export class MfaRequiredError extends AppError {
  readonly code = 'MFA_REQUIRED';
  readonly status = 403;
}

/**
 * The account has an authenticator app, but this sign-in didn't use it (Google or Microsoft, or a
 * session from before the rule): enter a code to confirm the session.
 */
export class MfaStepUpError extends AppError {
  readonly code = 'MFA_STEP_UP';
  readonly status = 403;
}

/** The change conflicts with the current state (stale version, last admin, duplicate…). */
export class ConflictError extends AppError {
  readonly code = 'CONFLICT';
  readonly status = 409;
}

/**
 * Someone else changed the row since the version the change was made on (a trip's `rev`). The route answers
 * 409 with the current version, so the page shows it before anything is saved over it.
 */
export class StaleChangeError extends ConflictError {}

/** A trip photo is stored once and never replaced. To whoever sent it twice, this is good news: it is there. */
export class AlreadyUploadedError extends AppError {
  readonly code = 'ALREADY_UPLOADED';
  readonly status = 409;
}

/** Too many requests from one user in a short time; try again after `retryAfterSeconds`. */
export class RateLimitedError extends AppError {
  readonly code = 'RATE_LIMITED';
  readonly status = 429;

  constructor(
    message: string,
    readonly retryAfterSeconds: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** A download given up before its file was built: it took too long, the visitor left, or the server is stopping. */
export class ExportStoppedError extends AppError {
  readonly code = 'EXPORT_STOPPED';
  readonly status = 503;

  constructor(
    message: string,
    /** Nobody is waiting for the answer, so it isn't worth an error in the log. */
    readonly cancelled = false,
  ) {
    super(message);
  }
}

/** A background job ended from outside: it took too long, needed too much memory, or the server is stopping. */
export class JobStoppedError extends AppError {
  readonly code = 'JOB_STOPPED';
  readonly status = 503;
}

/** The resource or route does not exist (or is disabled). */
export class NotFoundError extends AppError {
  readonly code = 'NOT_FOUND';
  readonly status = 404;
}

export class PdfError extends AppError {
  readonly code = 'PDF_INVALID';
  readonly status = 422;
}

export class PlanError extends AppError {
  readonly code = 'PLAN_FAILED';
  readonly status = 422;
}

/** Every configured model's quota is exhausted (e.g. free-tier daily limit). */
export class LlmQuotaError extends AppError {
  readonly code = 'LLM_QUOTA_EXHAUSTED';
  readonly status = 503;

  constructor(
    message: string,
    readonly retryAfterSeconds: number | null,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export class LlmUnavailableError extends AppError {
  readonly code = 'LLM_UNAVAILABLE';
  readonly status = 503;
}

export class LlmOutputError extends AppError {
  readonly code = 'LLM_OUTPUT_INVALID';
  readonly status = 502;

  constructor(
    message: string,
    readonly raw: string | undefined,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** The model hit its output token limit; callers should split the work and retry. */
export class TruncatedOutputError extends AppError {
  readonly code = 'LLM_OUTPUT_TRUNCATED';
  readonly status = 502;
}

/** An outside data source (e.g. the harvest summaries service) failed or answered nonsense. */
export class UpstreamError extends AppError {
  readonly code = 'UPSTREAM_FAILED';
  readonly status = 502;
}
