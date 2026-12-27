/**
 * Role-based access control: what each role may do, as resource → actions statements.
 *
 * Code checks permissions, never role names, so a new tier (editor, viewer…) is only a new
 * entry in `ROLES`. Pure and dependency-free: the auth adapter (`infra/auth`) builds Better
 * Auth's access control from it, and the Web app imports it to show or hide controls. The
 * server always enforces; the UI only hides.
 */

/** Every resource and the actions that can be granted on it. */
export const STATEMENTS = {
  hunt: ['read', 'create', 'update', 'delete', 'revert'],
  lookup: ['read', 'create', 'update', 'merge', 'delete'],
  publicLand: ['read', 'create', 'update', 'delete'],
  geometry: ['upload', 'delete'],
  import: ['read', 'run'],
  /**
   * Data sources (admin Data sources page): `read` the sources, loads and aliases; `stage` a load
   * (fetch, upload, form, restore) or discard one; `apply` a load and keep place aliases. Split so a
   * future editor role can stage loads an admin applies.
   */
  data: ['read', 'stage', 'apply'],
  audit: ['read'],
  /** Reported trip messages: staff see only the reported message and its photo, never the rest of the trip. */
  report: ['read', 'resolve'],
  /** Gates the whole admin area (UI and `/api/admin/*`); holders must also enrol MFA. */
  adminArea: ['access'],
  /** Better Auth's admin plugin checks these names for its user-management endpoints. */
  user: [
    'create',
    'list',
    'set-role',
    'ban',
    'impersonate',
    'impersonate-admins',
    'delete',
    'set-password',
    'set-email',
    'set-phone',
    'get',
    'update',
  ],
  session: ['list', 'revoke', 'delete'],
  /** Inviting someone to the site by email, on a friend's behalf (account features, not the admin area). */
  friendInvite: ['send'],
} as const;

export type Resource = keyof typeof STATEMENTS;
export type Action<R extends Resource> = (typeof STATEMENTS)[R][number];
/** A permission request or grant: `{ hunt: ['update'] }`. */
export type Permissions = { readonly [R in Resource]?: readonly Action<R>[] };

/** Everything, minus impersonation (not offered: it would blur the audit trail). */
const ALL: Permissions = {
  hunt: STATEMENTS.hunt,
  lookup: STATEMENTS.lookup,
  publicLand: STATEMENTS.publicLand,
  geometry: STATEMENTS.geometry,
  import: STATEMENTS.import,
  data: STATEMENTS.data,
  audit: STATEMENTS.audit,
  report: STATEMENTS.report,
  adminArea: STATEMENTS.adminArea,
  user: ['create', 'list', 'set-role', 'ban', 'delete', 'set-password', 'set-email', 'get', 'update'],
  session: STATEMENTS.session,
  friendInvite: STATEMENTS.friendInvite,
};

/**
 * The roles that exist. Add a tier here (e.g. `editor: { adminArea: ['access'], hunt: [...] }`);
 * routes and screens pick it up through their permission checks.
 */
export const ROLES = {
  /** Full control. Today every staff account is an admin. */
  admin: ALL,
  /** Default for self-registration (when enabled): their own account, and inviting friends to the site. */
  user: { friendInvite: ['send'] },
} as const satisfies Record<string, Permissions>;

export type RoleName = keyof typeof ROLES;
export const ROLE_NAMES = Object.keys(ROLES) as RoleName[];
export const DEFAULT_ROLE: RoleName = 'user';
/** The role that must always have at least one holder. */
export const OWNER_ROLE: RoleName = 'admin';

export function isRoleName(value: string): value is RoleName {
  return Object.hasOwn(ROLES, value);
}

/** Roles from Better Auth's stored form ("admin" or "admin,editor"); unknown names are ignored. */
export function parseRoles(stored: string | null | undefined): RoleName[] {
  return (stored ?? DEFAULT_ROLE)
    .split(',')
    .map((r) => r.trim())
    .filter(isRoleName);
}

/** True when any of the roles grants every requested action. */
export function hasPermission(stored: string | null | undefined, requested: Permissions): boolean {
  const entries = Object.entries(requested) as [Resource, readonly string[]][];
  return parseRoles(stored).some((role) => {
    const granted: Permissions = ROLES[role];
    return entries.every(([resource, actions]) => {
      const allowed: readonly string[] = granted[resource] ?? [];
      return actions.every((a) => allowed.includes(a));
    });
  });
}

/** Permission to enter the admin area (which also requires MFA). */
export const ADMIN_AREA: Permissions = { adminArea: ['access'] };
