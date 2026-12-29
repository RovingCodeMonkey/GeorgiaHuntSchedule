/** What verifying a booklet's extraction found (`services/verify.ts`): only one that passes is imported, unless staff force it. */

export interface VerificationCheck {
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface AreaSummary {
  readonly name: string;
  readonly type: string;
  readonly pages: string;
  readonly rows: number;
  readonly status: 'ok' | 'no hunts this year' | 'MISSING';
}

export interface VerificationReport {
  readonly passed: boolean;
  readonly checks: readonly VerificationCheck[];
  readonly areas: readonly AreaSummary[];
}
