import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { config } from "./config.js";
import { one, query } from "./db.js";

/**
 * Who may do what.
 *
 * Four roles:
 * - super_admin and admin: everything, everywhere, including Creator Control.
 *   They are equal; `isSuperAdmin` is true for both (an active admin).
 * - coach: their country and assigned intramurals; the coach basics, plus any
 *   field privileges an admin has granted.
 * - parent: only their own verified children, and those children's intramurals.
 *
 * Every check runs on the server. The web app hides what a person cannot use,
 * but hiding is never the protection.
 */

export type Role = "super_admin" | "admin" | "coach" | "headmaster" | "parent";

/** Permissions a super admin toggles per admin (the checkboxes in Creator Control). */
export const ADMIN_PERMISSIONS = [
  "schedules.edit",     // Can edit schedules, sessions and the Setup tab
  "players.register",   // Can register players
  "roles.assign",       // Can assign coach roles (session roles and coaches to the intramural)
  "airtable.manage",    // Can manage Airtable links
  "parents.approve",    // Can approve parent accounts
  "attendance.take",    // Can take attendance
  "equipment.check",    // Can run the equipment checklist
  "payments.manage",    // Can add fees and record cash payments
  "reports.generate",   // Can generate matchday PDF reports
  "privileges.grant",   // Can grant field privileges to coaches
] as const;

/**
 * Powers a Super Admin can switch off for one Admin (Privilege Control).
 * Admins have everything by default; each key here revokes the permissions
 * listed with it, or a whole area of the app.
 */
export const RESTRICTIONS = {
  "intramurals.edit": { label: "Edit intramurals (Setup, schedules, Airtable)", permissions: ["schedules.edit", "airtable.manage", "can_edit_schedule", "can_manage_virtues_or_events"] },
  "payments.view": { label: "View payments and fees", permissions: ["payments.manage", "can_view_payment_status"] },
  "coaches.manage": { label: "Manage coaches (staff, assignments, privileges)", permissions: ["roles.assign", "privileges.grant", "can_assign_coach_roles"] },
  "parents.manage": { label: "Manage parent accounts", permissions: ["parents.approve"] },
  "players.register": { label: "Register and edit players", permissions: ["players.register", "can_manage_players_attendance", "can_manage_attendance"] },
  "attendance.take": { label: "Take attendance", permissions: ["attendance.take", "can_manage_players_attendance", "can_manage_attendance"] },
  "reports.generate": { label: "Matchday PDF reports", permissions: ["reports.generate"] },
  "equipment.check": { label: "Equipment checklist", permissions: ["equipment.check"] },
  "analytics.view": { label: "Attendance analytics", permissions: [] },
  "parents.preview": { label: "Preview the parent view", permissions: [] },
} as const;
export type Restriction = keyof typeof RESTRICTIONS;

/** Field privileges an admin can hand to a coach (never Setup or delete controls). */
export const COACH_GRANTABLE = [
  "attendance.take",
  "players.register",
  "equipment.check",
  "reports.generate",
] as const;

/**
 * Granular per-intramural feature privileges configured per staff member in
 * Creator Control (Intramural Access & Privileges).
 */
export const INTRAMURAL_PRIVILEGES = [
  "can_edit_schedule",
  "can_assign_coach_roles",
  "can_manage_players_attendance",
  "can_post_updates",
  "can_manage_virtues_or_events",
  "can_view_payment_status",
] as const;
export type IntramuralPrivilege = (typeof INTRAMURAL_PRIVILEGES)[number];

/** Only a super admin can grant this: work outside one's own country. */
export const COUNTRY_OVERRIDE = "country.override";

/** What every active coach (and admin) can do in their intramurals. */
export const STAFF_BASE = [
  "sessions.view",
  "availability.answer",
  "roster.view",
  "mentorship.write",
  "tally.write",
  "virtues.score",
  "feedback.write",
  "injuries.report",
] as const;

export type Permission =
  | (typeof ADMIN_PERMISSIONS)[number]
  | (typeof STAFF_BASE)[number]
  | IntramuralPrivilege
  | "can_manage_attendance"
  | "can_post_announcements"
  | typeof COUNTRY_OVERRIDE;

export interface Grant {
  permission: string;
  intramuralId: number | null;
  expiresAt: string | null;
}

export interface Me {
  id: number;
  email: string;
  phone: string | null;
  name: string;
  positionTitle: string;
  /** Profile picture as a data URL, or null. */
  avatarUrl: string | null;
  role: Role;
  status: "pending" | "active" | "suspended";
  countryId: number | null;
  mustChangePassword: boolean;
  isSuperAdmin: boolean;
  /** The real Super Admin (not an Admin with equal powers). */
  isRealSuperAdmin: boolean;
  /** Read-only school headmaster bound to one school. */
  isHeadmaster: boolean;
  headmasterIntramuralId: number | null;
  /** Admins: powers a Super Admin has switched off. */
  restrictions: Restriction[];
  /** Set when a Super Admin is previewing this parent's portal (read-only). */
  previewBy?: number;
  /** Intramurals an admin/coach (or parent) is assigned to. */
  intramurals: number[];
  /** Per-intramural role for coaches/coordinators: intramuralId -> 'coach' | 'coordinator'. */
  intramuralRoles: Record<number, "coach" | "coordinator">;
  /** Per-intramural assigned age groups for coaches (empty array = all age groups). */
  ageGroupsByIntramural: Record<number, string[]>;
  /** Live (unexpired) permission grants. */
  grants: Grant[];
  /** Parents: verified children's player ids. */
  children: number[];
  /** Parents: the intramurals their verified children play in (plus any explicitly assigned). */
  childIntramurals: number[];
}

export function defaultPositionTitle(role: Role, intramuralRole?: "coach" | "coordinator" | null): string {
  if (role === "super_admin") return "Super Admin";
  if (role === "admin") return "Admin";
  if (role === "headmaster") return "School Headmaster";
  if (role === "parent") return "Parent";
  return intramuralRole === "coordinator" ? "Intramural Coordinator" : "Coach";
}

export function authorOf(user: Me, intramuralId?: number | null): { authorName: string; authorTitle: string } {
  const ir = intramuralId ? user.intramuralRoles[intramuralId] : null;
  return {
    authorName: user.name,
    authorTitle: user.positionTitle.trim() || defaultPositionTitle(user.role, ir),
  };
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public body?: Record<string, unknown>) {
    super(message);
  }
}

// ---- tokens -------------------------------------------------------------------
// {userId}.{tokenVersion}.{nonce}.{issuedAt}.{hmac}. Raising a user's
// token_version (sign out everywhere, role change, deletion) voids old tokens.

const TOKEN_DAYS = 60;

function sign(payload: string): string {
  return createHmac("sha256", config.tokenSecret).update(payload).digest("base64url");
}

export function issueToken(userId: number, version: number): string {
  const payload = `${userId}.${version}.${randomBytes(12).toString("base64url")}.${Date.now()}`;
  return `${payload}.${sign(payload)}`;
}

export function readToken(token: string): { userId: number; version: number } | null {
  const parts = token.split(".");
  if (parts.length !== 5) return null;
  const expected = Buffer.from(sign(parts.slice(0, 4).join(".")));
  const given = Buffer.from(parts[4]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const userId = Number(parts[0]);
  const version = Number(parts[1]);
  const issued = Number(parts[3]);
  if (!Number.isInteger(userId) || !Number.isInteger(version) || !Number.isFinite(issued)) return null;
  if (Date.now() - issued > TOKEN_DAYS * 86_400_000) return null;
  return { userId, version };
}

// ---- loading the signed-in person ---------------------------------------------

export function isCreatorEmail(email: string): boolean {
  return config.creatorEmail !== "" && email.trim().toLowerCase() === config.creatorEmail;
}

export async function loadMe(userId: number): Promise<(Me & { tokenVersion: number }) | null> {
  const row = await one(
    `SELECT id, email, phone, name, position_title AS "positionTitle", role, status, country_id AS "countryId",
            headmaster_intramural_id AS "headmasterIntramuralId", nullif(avatar, '') AS "avatarUrl",
            must_change_password AS "mustChangePassword", token_version AS "tokenVersion"
       FROM users WHERE id = $1`,
    [userId],
  );
  if (!row) return null;
  const isRealSuperAdmin = row.role === "super_admin" || isCreatorEmail(row.email);
  // Admins and Super Admins share identical, full-system control across every
  // intramural/club, user onboarding, privileges, parents, and M-PESA settings.
  const isSuperAdmin = isRealSuperAdmin || (row.role === "admin" && row.status === "active");
  const effectiveRole: Role = isRealSuperAdmin ? "super_admin" : row.role;
  const isHeadmaster = effectiveRole === "headmaster";
  const [assigned, grants, kids, restricted] = await Promise.all([
    query<{ id: number; intramuralRole: "coach" | "coordinator"; ageGroups: string[]; countryId: number }>(
      `SELECT ui.intramural_id AS id, ui.intramural_role AS "intramuralRole", ui.age_groups AS "ageGroups", i.country_id AS "countryId"
         FROM user_intramurals ui JOIN intramurals i ON i.id = ui.intramural_id
        WHERE ui.user_id = $1`,
      [userId],
    ),
    query<Grant>(
      `SELECT permission, intramural_id AS "intramuralId", expires_at AS "expiresAt"
         FROM user_permissions WHERE user_id = $1 AND (expires_at IS NULL OR expires_at > now())`,
      [userId],
    ),
    effectiveRole === "parent"
      ? query<{ id: number; intramuralId: number }>(
          `SELECT p.id, p.intramural_id AS "intramuralId" FROM parent_children pc
             JOIN players p ON p.id = pc.player_id
            WHERE pc.parent_id = $1 AND pc.verified_at IS NOT NULL`,
          [userId],
        )
      : Promise.resolve([]),
    row.role === "admin" && !isRealSuperAdmin
      ? query<{ restriction: Restriction }>(`SELECT restriction FROM admin_restrictions WHERE user_id = $1`, [userId])
      : Promise.resolve([]),
  ]);
  const hasCountryOverride = grants.some((g) => g.permission === COUNTRY_OVERRIDE);
  const visibleAssigned = effectiveRole === "coach" && !hasCountryOverride
    ? assigned.filter((a) => a.countryId === row.countryId)
    : isHeadmaster
      ? []
      : assigned;
  const intramuralRoles: Record<number, "coach" | "coordinator"> = {};
  const ageGroupsByIntramural: Record<number, string[]> = {};
  for (const a of visibleAssigned) {
    intramuralRoles[a.id] = a.intramuralRole;
    ageGroupsByIntramural[a.id] = Array.isArray(a.ageGroups) ? a.ageGroups : [];
  }
  const assignedIds = visibleAssigned.map((a) => a.id);
  const headmasterIntramuralId: number | null = isHeadmaster ? (row.headmasterIntramuralId ?? null) : null;
  // A parent whose school a Super Admin chose sees only that school (and only children there).
  const parentLocked = effectiveRole === "parent" && assignedIds.length > 0;
  const visibleKids = parentLocked ? kids.filter((k) => assignedIds.includes(k.intramuralId)) : kids;
  return {
    ...row,
    positionTitle: row.positionTitle ?? "",
    role: effectiveRole,
    isSuperAdmin,
    isRealSuperAdmin,
    isHeadmaster,
    headmasterIntramuralId,
    restrictions: restricted.map((r) => r.restriction).filter((r) => r in RESTRICTIONS),
    status: isRealSuperAdmin ? "active" : row.status,
    intramurals: assignedIds,
    intramuralRoles,
    ageGroupsByIntramural,
    grants,
    children: visibleKids.map((k) => k.id),
    childIntramurals: parentLocked
      ? assignedIds
      : [...new Set([...kids.map((k) => k.intramuralId), ...(effectiveRole === "parent" ? assignedIds : [])])],
  };
}

export function me(req: Request): Me {
  const found = (req as Request & { me?: Me }).me;
  if (!found) throw new HttpError(401, "Please sign in");
  return found;
}

// ---- parent preview tokens ---------------------------------------------------------
// pv.{parentId}.{adminId}.{issuedAt}.{hmac}: lets a Super Admin (or permitted
// Admin) open the parent portal exactly as that parent sees it, read-only, for 30 minutes.

const PREVIEW_MS = 30 * 60 * 1000;

export function issuePreviewToken(parentId: number, adminId: number): string {
  const payload = `pv.${parentId}.${adminId}.${Date.now()}`;
  return `${payload}.${sign(payload)}`;
}

function readPreviewToken(token: string): { parentId: number; adminId: number } | null {
  const parts = token.split(".");
  if (parts.length !== 5 || parts[0] !== "pv") return null;
  const expected = Buffer.from(sign(parts.slice(0, 4).join(".")));
  const given = Buffer.from(parts[4]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const [parentId, adminId, issued] = parts.slice(1, 4).map(Number);
  if (!Number.isInteger(parentId) || !Number.isInteger(adminId) || Date.now() - issued > PREVIEW_MS) return null;
  return { parentId, adminId };
}

/** Admins have a power unless a Super Admin switched it off. */
export function allowed(user: Me, restriction: Restriction): boolean {
  if (!user.isSuperAdmin) return false;
  return !user.restrictions.includes(restriction);
}

export function requireAllowed(user: Me, restriction: Restriction): void {
  if (!user.isSuperAdmin) throw new HttpError(403, "Only an Admin or Super Admin can do this");
  if (user.restrictions.includes(restriction)) throw new HttpError(403, `A Super Admin has switched off "${RESTRICTIONS[restriction].label}" for your account`);
}

export function requireRealSuperAdmin(user: Me): void {
  if (!user.isRealSuperAdmin) throw new HttpError(403, "Only the Super Admin can do this");
}

/** Every API route except sign-up, sign-in, public pages and the M-PESA callback sits behind this. */
export async function requireUser(req: Request, _res: Response, next: NextFunction): Promise<void> {
  let header = req.headers.authorization ?? "";
  if (
    !header &&
    req.method === "GET" &&
    typeof req.query.token === "string" &&
    req.query.token.trim() &&
    (/^\/sessions\/\d+\/report\.pdf$/.test(req.path) || req.path === "/analytics/attendance")
  ) {
    header = `Bearer ${req.query.token.trim()}`;
  }
  if (header.startsWith("Bearer pv.")) {
    const pv = readPreviewToken(header.slice(7));
    const admin = pv ? await loadMe(pv.adminId) : null;
    const parent = pv && admin && allowed(admin, "parents.preview") && admin.status === "active" ? await loadMe(pv.parentId) : null;
    if (!parent || parent.role !== "parent") throw new HttpError(401, "This preview has ended. Open it again from Creator Control.");
    // Read-only: a preview can look, never change anything.
    if (req.method !== "GET") throw new HttpError(403, "This is a preview. Nothing can be changed here.");
    (req as Request & { me?: Me }).me = { ...parent, previewBy: admin!.id };
    next();
    return;
  }
  const token = header.startsWith("Bearer ") ? readToken(header.slice(7)) : null;
  const found = token ? await loadMe(token.userId) : null;
  if (!found || found.tokenVersion !== token!.version) throw new HttpError(401, "Please sign in");
  if (found.status === "suspended") throw new HttpError(403, "This account is suspended. Contact your coordinator.");
  (req as Request & { me?: Me }).me = found;
  next();
}

// ---- the checks ----------------------------------------------------------------

export interface IntramuralRef {
  id: number;
  countryId: number;
}

const intramuralCache = new Map<number, IntramuralRef>();

/** An intramural's country (cached: intramurals never change country). */
export async function intramuralRef(id: number): Promise<IntramuralRef> {
  const cached = intramuralCache.get(id);
  if (cached) return cached;
  const row = await one<IntramuralRef>(`SELECT id, country_id AS "countryId" FROM intramurals WHERE id = $1`, [id]);
  if (!row) throw new HttpError(404, "That intramural does not exist");
  intramuralCache.set(id, row);
  return row;
}

function hasGrant(user: Me, permission: string, intramuralId: number | null): boolean {
  return user.grants.some((g) => g.permission === permission && (g.intramuralId === null || g.intramuralId === intramuralId));
}

/**
 * Can this person see this intramural at all?
 * - super admins: yes
 * - parents: only the intramurals of their verified children
 * - admins and coaches: only assigned intramurals in their own country
 *   (unless a super admin gave them the country override)
 */
export function canSeeIntramural(user: Me, ref: IntramuralRef): boolean {
  if (user.isSuperAdmin) return true;
  if (user.status !== "active") return false;
  if (user.isHeadmaster) return user.headmasterIntramuralId !== null && user.headmasterIntramuralId === ref.id;
  if (user.role === "parent") return user.childIntramurals.includes(ref.id);
  if (!user.intramurals.includes(ref.id)) return false;
  return ref.countryId === user.countryId || hasGrant(user, COUNTRY_OVERRIDE, null);
}

/** Equivalent permissions so canonical granular checkboxes and legacy keys stay in sync. */
const PERMISSION_ALIASES: Record<string, readonly string[]> = {
  "schedules.edit": ["can_edit_schedule"],
  "can_edit_schedule": ["schedules.edit"],
  "roles.assign": ["can_assign_coach_roles"],
  "can_assign_coach_roles": ["roles.assign"],
  "attendance.take": ["can_manage_players_attendance", "can_manage_attendance"],
  "players.register": ["can_manage_players_attendance", "can_manage_attendance"],
  "can_manage_players_attendance": ["attendance.take", "players.register", "can_manage_attendance"],
  "can_manage_attendance": ["can_manage_players_attendance", "attendance.take", "players.register"],
  "can_post_updates": ["can_post_announcements"],
  "can_post_announcements": ["can_post_updates"],
  "can_view_payment_status": ["payments.manage"],
};

/** Can this person do `permission` in this intramural? */
export function can(user: Me, permission: Permission, ref: IntramuralRef): boolean {
  if (user.isSuperAdmin) return !revokedForAdmin(user, permission);
  if (user.role === "parent" || user.isHeadmaster || !canSeeIntramural(user, ref)) return false;
  if ((STAFF_BASE as readonly string[]).includes(permission)) return true;
  if (hasGrant(user, permission, ref.id)) return true;
  const aliases = PERMISSION_ALIASES[permission];
  return aliases ? aliases.some((a) => hasGrant(user, a, ref.id)) : false;
}

function revokedForAdmin(user: Me, permission: string): boolean {
  return user.restrictions.some((r) => (RESTRICTIONS[r].permissions as readonly string[]).includes(permission));
}

export async function requireSee(user: Me, intramuralId: number): Promise<IntramuralRef> {
  const ref = await intramuralRef(intramuralId);
  if (!canSeeIntramural(user, ref)) throw new HttpError(403, "You do not have access to this intramural");
  return ref;
}

export async function requirePermission(user: Me, permission: Permission, intramuralId: number): Promise<IntramuralRef> {
  const ref = await intramuralRef(intramuralId);
  if (!canSeeIntramural(user, ref)) throw new HttpError(403, "You do not have access to this intramural");
  if (!can(user, permission, ref)) throw new HttpError(403, `You need the "${permission}" permission for this`);
  return ref;
}

export function requireStaff(user: Me): void {
  if (user.role === "parent" || user.isHeadmaster) throw new HttpError(403, "This is for coaches and admins");
  if (user.status !== "active") throw new HttpError(403, "Your account is waiting for approval");
}

export function requireHeadmaster(user: Me): number {
  if (!user.isHeadmaster || user.status !== "active" || user.headmasterIntramuralId == null) {
    throw new HttpError(403, "This is only available to an active school headmaster");
  }
  return user.headmasterIntramuralId;
}

/** Creator Control and other full-access actions: Admins and Super Admins (they are equal). */
export function requireSuperAdmin(user: Me): void {
  if (!user.isSuperAdmin) throw new HttpError(403, "Only an Admin or Super Admin can do this");
}

/** Returns null if unrestricted (admin, headmaster, parent, or coach with no age-group filter); otherwise the non-empty allowed age groups. */
export function coachAgeGroups(user: Me, intramuralId: number): string[] | null {
  if (user.isSuperAdmin || user.isHeadmaster || user.role === "parent") return null;
  const groups = user.ageGroupsByIntramural[intramuralId];
  return groups && groups.length > 0 ? groups : null;
}

export function canAccessAgeGroup(user: Me, intramuralId: number, category: string | null | undefined): boolean {
  const allowedGroups = coachAgeGroups(user, intramuralId);
  if (allowedGroups === null) return true;
  return Boolean(category) && allowedGroups.includes(category!);
}

/**
 * Player-level access: parents only their own verified children; headmasters
 * only players in their bound school; coaches only players in their assigned
 * intramurals and age groups.
 */
export async function requirePlayer(user: Me, playerId: number): Promise<{ id: number; intramuralId: number; category: string; ref: IntramuralRef }> {
  const row = await one<{ id: number; intramuralId: number; category: string }>(
    `SELECT id, intramural_id AS "intramuralId", category FROM players WHERE id = $1`,
    [playerId],
  );
  if (!row) throw new HttpError(404, "That player does not exist");
  const ref = await intramuralRef(row.intramuralId);
  if (user.role === "parent" && !user.isSuperAdmin) {
    if (user.status !== "active" || !user.children.includes(playerId)) throw new HttpError(403, "You can only see your own children");
  } else if (!canSeeIntramural(user, ref)) {
    throw new HttpError(403, "You do not have access to this player");
  } else if (!canAccessAgeGroup(user, row.intramuralId, row.category)) {
    throw new HttpError(403, "You only have access to players in your assigned age groups");
  }
  return { ...row, ref };
}

/** The intramurals this person can see, for list queries. NULL means all (super admin). */
export function visibleIntramuralIds(user: Me): number[] | null {
  if (user.isSuperAdmin) return null;
  if (user.status !== "active") return [];
  if (user.isHeadmaster) return user.headmasterIntramuralId !== null ? [user.headmasterIntramuralId] : [];
  if (user.role === "parent") return user.childIntramurals;
  return user.intramurals;
}

// ---- sign-in throttling ----------------------------------------------------------

const WINDOW_MS = 15 * 60 * 1000;
const failures = new Map<string, { count: number; since: number }>();

export function checkLoginAllowed(key: string): void {
  const entry = failures.get(key);
  if (entry && Date.now() - entry.since < WINDOW_MS && entry.count >= 10) {
    throw new HttpError(429, "Too many failed attempts. Wait 15 minutes and try again.");
  }
}

export function noteLoginFailure(key: string): void {
  const entry = failures.get(key);
  if (!entry || Date.now() - entry.since >= WINDOW_MS) failures.set(key, { count: 1, since: Date.now() });
  else entry.count += 1;
}

export function clearLoginFailures(key: string): void {
  failures.delete(key);
}

export async function audit(actorId: number | null, action: string, detail: Record<string, unknown> = {}): Promise<void> {
  await query(`INSERT INTO audit_log (actor_id, action, detail) VALUES ($1, $2, $3)`, [actorId, action, JSON.stringify(detail)]);
}
