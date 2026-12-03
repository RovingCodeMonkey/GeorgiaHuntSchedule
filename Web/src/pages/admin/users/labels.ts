import { ROLE_NAMES, type RoleName } from '@ga-hunts/api/permissions';
import type { ManagedUser } from '../../../admin/api';

const ROLE_LABELS: Readonly<Record<RoleName, string>> = {
  admin: 'Administrator',
  user: 'User (no admin access)',
};
/** Stored roles may name a tier this build doesn't know yet; show those as they are. */
const KNOWN_ROLE_LABELS: Readonly<Partial<Record<string, string>>> = ROLE_LABELS;

export const roleLabel = (role: string | null): string =>
  (role ?? 'user')
    .split(',')
    .map((r) => KNOWN_ROLE_LABELS[r.trim()] ?? r)
    .join(', ');

export const ROLE_OPTIONS = ROLE_NAMES.map((r) => ({ value: r, label: ROLE_LABELS[r] }));

export const STATUS = {
  active: { label: 'Active', color: 'green' },
  invited: { label: 'Invited', color: 'blue' },
  pending: { label: 'Awaiting approval', color: 'orange' },
  disabled: { label: 'Disabled', color: 'red' },
} as const;

const METHOD_LABELS: Readonly<Record<string, string>> = {
  password: 'Password',
  google: 'Google',
  microsoft: 'Microsoft',
  passkey: 'Passkey',
};

export const methodLabels = (methods: readonly string[]): string =>
  methods.map((m) => METHOD_LABELS[m] ?? m).join(', ') || '—';

export type DialogType = 'role' | 'disable' | 'sessions' | 'delete';
export type Dialog = { readonly type: DialogType; readonly user: ManagedUser } | null;
