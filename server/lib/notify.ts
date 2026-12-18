import { query, type Queryable, getPool } from "../db.js";

export interface NotificationInput {
  kind: "injury" | "payment" | "schedule" | "approval" | "award" | "privileges" | "update" | "general";
  title: string;
  body?: string;
  link?: string;
  urgent?: boolean;
  authorName?: string;
  authorTitle?: string;
}

export async function notify(userIds: number[], n: NotificationInput, client: Queryable = getPool()): Promise<void> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return;
  await query(
    `INSERT INTO notifications (user_id, kind, title, body, link, urgent, author_name, author_title)
     SELECT unnest($1::int[]), $2, $3, $4, $5, $6, $7, $8`,
    [ids, n.kind, n.title, n.body ?? "", n.link ?? "", n.urgent ?? false, n.authorName ?? "", n.authorTitle ?? ""],
    client,
  );
}

/** Verified parents with a child in (or explicitly assigned to) an intramural. */
export async function parentsOf(playerId: number, client: Queryable = getPool()): Promise<number[]> {
  const rows = await query<{ id: number }>(
    `SELECT parent_id AS id FROM parent_children WHERE player_id = $1 AND verified_at IS NOT NULL`,
    [playerId],
    client,
  );
  return rows.map((r) => r.id);
}

/** Verified parents with a child in an intramural (plus parents explicitly assigned to that intramural). */
export async function parentsInIntramural(intramuralId: number): Promise<number[]> {
  const rows = await query<{ id: number }>(
    `SELECT DISTINCT pc.parent_id AS id FROM parent_children pc JOIN players p ON p.id = pc.player_id
      WHERE p.intramural_id = $1 AND pc.verified_at IS NOT NULL
     UNION
     SELECT ui.user_id AS id FROM user_intramurals ui JOIN users u ON u.id = ui.user_id
      WHERE ui.intramural_id = $1 AND u.role = 'parent' AND u.status = 'active'`,
    [intramuralId],
  );
  return rows.map((r) => r.id);
}

/** Active coaches/coordinators assigned to an intramural plus all active admins/super_admins. */
export async function staffInIntramural(intramuralId: number): Promise<number[]> {
  const rows = await query<{ id: number }>(
    `SELECT ui.user_id AS id FROM user_intramurals ui JOIN users u ON u.id = ui.user_id
      WHERE ui.intramural_id = $1 AND u.role IN ('coach', 'admin', 'super_admin') AND u.status = 'active'
     UNION
     SELECT u.id FROM users u WHERE u.role IN ('admin', 'super_admin') AND u.status = 'active'`,
    [intramuralId],
  );
  return rows.map((r) => r.id);
}

/** People who can approve parents for an intramural: all active admins and super admins, plus any staff granted parents.approve. */
export async function parentApprovers(intramuralId: number): Promise<number[]> {
  const rows = await query<{ id: number }>(
    `SELECT u.id FROM users u WHERE u.role IN ('super_admin', 'admin') AND u.status = 'active'
     UNION
     SELECT ui.user_id FROM user_intramurals ui
       JOIN users u ON u.id = ui.user_id AND u.status = 'active'
       JOIN user_permissions up ON up.user_id = ui.user_id AND up.permission = 'parents.approve'
            AND (up.intramural_id IS NULL OR up.intramural_id = ui.intramural_id)
            AND (up.expires_at IS NULL OR up.expires_at > now())
      WHERE ui.intramural_id = $1`,
    [intramuralId],
  );
  return rows.map((r) => r.id);
}

/** Every active Admin and Super Admin (they share the same powers). */
export async function allAdmins(): Promise<number[]> {
  const rows = await query<{ id: number }>(`SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND status = 'active'`);
  return rows.map((r) => r.id);
}
