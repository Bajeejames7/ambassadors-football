import { Router } from "express";
import { z } from "zod";
import { HttpError, audit, can, canAccessAgeGroup, coachAgeGroups, me, requirePermission, requirePlayer, requireSee, requireStaff } from "../auth.js";
import { notify, parentApprovers, parentsOf } from "../lib/notify.js";
import { one, query } from "../db.js";
import { isDate, normalizeEmail, normalizePhone, seasonOf, titleCaseName, today } from "../util.js";
import {
  playerInput, registerPlayer, recordAttendance, attendanceInput, injuryInput, reportInjury,
} from "../lib/field.js";

export const playerRoutes = Router();

const PLAYER_FIELDS = `p.id, p.intramural_id AS "intramuralId", p.first_name AS "firstName", p.last_name AS "lastName",
  p.date_of_birth AS "dateOfBirth", p.birth_year AS "birthYear", p.category, p.team, nullif(p.requested_team, '') AS "requestedTeam", p.source, p.active, p.airtable_record_id AS "airtableRecordId", p.created_at AS "createdAt"`;
const GUARDIAN_FIELDS = `p.guardian_name AS "guardianName", p.guardian_email AS "guardianEmail", p.guardian_phone AS "guardianPhone", p.medical_notes AS "medicalNotes"`;

/** The roster (cached on phones for offline check-in). */
playerRoutes.get("/intramurals/:id/players", async (req, res) => {
  const user = me(req);
  requireStaff(user);
  const id = Number(req.params.id);
  const ref = await requirePermission(user, "roster.view", id);
  const q = String(req.query.q ?? "").trim().toLowerCase();
  const canViewPayments = can(user, "can_view_payment_status", ref) || can(user, "payments.manage", ref);
  // Always scope coaches to their assigned age groups (when non-empty).
  const scopedAgeGroups = coachAgeGroups(user, id) ?? [];
  const rows = await query(
    `SELECT ${PLAYER_FIELDS}, ${GUARDIAN_FIELDS},
            EXISTS (SELECT 1 FROM parent_children pc WHERE pc.player_id = p.id AND pc.verified_at IS NOT NULL) AS "hasParentAccount",
            (SELECT count(*)::int FROM unpaid_alerts ua WHERE ua.player_id = p.id AND ua.resolved_at IS NULL) AS "unpaidAlerts"
       FROM players p WHERE p.intramural_id = $1 AND p.active
        AND ($2 = '' OR lower(p.first_name || ' ' || p.last_name) LIKE '%' || $2 || '%')
        AND (cardinality($3::text[]) = 0 OR p.category = ANY($3::text[]))
      ORDER BY p.category, p.first_name, p.last_name`,
    [id, q, scopedAgeGroups],
  );
  res.json(canViewPayments ? rows : rows.map(({ unpaidAlerts: _u, ...rest }) => rest));
});

playerRoutes.post("/intramurals/:id/players", async (req, res) => {
  const result = await registerPlayer(me(req), playerInput.parse({ ...req.body, intramuralId: Number(req.params.id) }));
  res.status(result.duplicate ? 200 : 201).json(result);
});

const editInput = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().max(60),
  dateOfBirth: z.string().refine(isDate).nullable(),
  birthYear: z.number().int().min(1990).max(2100).nullable(),
  category: z.string().max(40),
  team: z.string().max(40),
  guardianName: z.string().max(100),
  guardianEmail: z.string().max(200),
  guardianPhone: z.string().max(30),
  medicalNotes: z.string().max(1000),
  active: z.boolean(),
}).partial();

playerRoutes.patch("/players/:id", async (req, res) => {
  const user = me(req);
  requireStaff(user);
  const p = await requirePlayer(user, Number(req.params.id));
  await requirePermission(user, "players.register", p.intramuralId);
  const e = editInput.parse(req.body);
  if (e.category !== undefined && !canAccessAgeGroup(user, p.intramuralId, e.category)) {
    throw new HttpError(403, "You can only assign players to your assigned age groups");
  }
  const im = await one<{ hasVirtueTeams: boolean }>(
    `SELECT has_virtue_teams AS "hasVirtueTeams" FROM intramurals WHERE id = $1`,
    [p.intramuralId],
  );
  const team = e.team !== undefined ? (im?.hasVirtueTeams ? e.team : "") : undefined;
  const phone = e.guardianPhone ? normalizePhone(e.guardianPhone) : e.guardianPhone;
  if (e.guardianPhone && !phone) throw new HttpError(400, "The parent's phone number does not look right");
  const cols: Record<string, unknown> = {
    first_name: e.firstName && titleCaseName(e.firstName), last_name: e.lastName !== undefined ? titleCaseName(e.lastName) : undefined,
    date_of_birth: e.dateOfBirth, birth_year: e.birthYear, category: e.category, team,
    guardian_name: e.guardianName !== undefined ? titleCaseName(e.guardianName) : undefined,
    guardian_email: e.guardianEmail !== undefined ? normalizeEmail(e.guardianEmail) : undefined, guardian_phone: phone,
    medical_notes: e.medicalNotes, active: e.active,
  };
  const set = Object.entries(cols).filter(([, v]) => v !== undefined);
  if (set.length) {
    await query(`UPDATE players SET ${set.map(([k], n) => `${k} = $${n + 2}`).join(", ")} WHERE id = $1`, [p.id, ...set.map(([, v]) => v)]).catch((err) => {
      if (err.code === "23505") throw new HttpError(409, "Another player with this name and birthday is already registered here");
      throw err;
    });
  }
  res.json({ ok: true });
});

/**
 * Everything about one child's progress: the heart of the Parent Dashboard.
 * Parents get only their own verified children (requirePlayer); coach-only
 * mentorship notes are never included.
 */
playerRoutes.get("/players/:id/progress", async (req, res) => {
  const user = me(req);
  const p = await requirePlayer(user, Number(req.params.id));
  const staff = user.role !== "parent" && !user.isHeadmaster;
  const season = String(req.query.season ?? seasonOf(today()));
  const player = await one(
    `SELECT ${PLAYER_FIELDS}${staff ? `, ${GUARDIAN_FIELDS}` : ""}, i.name AS "intramuralName", i.color, i.short_code AS "shortCode"
       FROM players p JOIN intramurals i ON i.id = p.intramural_id WHERE p.id = $1`,
    [p.id],
  );
  const [attendance, history, feedback, virtues, virtueTrend, awards, injuries, seasons] = await Promise.all([
    one(
      `SELECT count(*) FILTER (WHERE a.status IN ('present','late')) AS attended, count(*) AS recorded,
              round(100.0 * count(*) FILTER (WHERE a.status IN ('present','late')) / nullif(count(*),0)) AS rate
         FROM attendance a JOIN sessions s ON s.id = a.session_id WHERE a.player_id = $1 AND to_char(s.date,'YYYY') = $2`,
      [p.id, season],
    ),
    query(
      `SELECT s.id AS "sessionId", s.date, s.kind, s.title, a.status, a.checked_in_at AS "checkedInAt"
         FROM attendance a JOIN sessions s ON s.id = a.session_id WHERE a.player_id = $1 ORDER BY s.date DESC LIMIT 30`,
      [p.id],
    ),
    query(
      `SELECT f.id, f.category, f.rating, f.note, f.created_at AS "createdAt", u.name AS coach, u.position_title AS "coachTitle", s.date AS "sessionDate"
         FROM coach_feedback f LEFT JOIN users u ON u.id = f.coach_id LEFT JOIN sessions s ON s.id = f.session_id
        WHERE f.player_id = $1 ${staff ? "" : "AND f.visible_to_parent"} ORDER BY f.created_at DESC LIMIT 50`,
      [p.id],
    ),
    query(
      `SELECT virtue, round(avg(score)::numeric, 1) AS average, count(*) AS entries
         FROM virtue_scores WHERE player_id = $1 AND season = $2 GROUP BY virtue`,
      [p.id, season],
    ),
    // Month-by-month average, to show growth across the season.
    query(
      `SELECT to_char(created_at, 'YYYY-MM') AS month, virtue, round(avg(score)::numeric, 1) AS average
         FROM virtue_scores WHERE player_id = $1 AND season = $2 GROUP BY 1, 2 ORDER BY 1`,
      [p.id, season],
    ),
    query(
      `SELECT a.id, a.award, a.virtue, a.reason, a.week_of AS "weekOf", u.name AS "awardedBy"
         FROM character_awards a LEFT JOIN users u ON u.id = a.awarded_by WHERE a.player_id = $1 ORDER BY a.week_of DESC LIMIT 20`,
      [p.id],
    ),
    query(
      `SELECT j.id, j.severity, j.body_part AS "bodyPart", j.description, j.action_taken AS "actionTaken",
              j.created_at AS "createdAt", j.parent_acknowledged_at AS "acknowledgedAt", u.name AS "reportedBy", u.position_title AS "reportedByTitle"
         FROM injuries j LEFT JOIN users u ON u.id = j.reported_by WHERE j.player_id = $1 ORDER BY j.created_at DESC LIMIT 20`,
      [p.id],
    ),
    query(`SELECT DISTINCT season FROM virtue_scores WHERE player_id = $1 ORDER BY season DESC`, [p.id]),
  ]);
  const VIRTUES = ["temperance", "wisdom", "fortitude", "justice", "teamwork", "discipline"];
  const byVirtue = new Map(virtues.map((v) => [v.virtue, v]));
  res.json({
    player,
    season,
    seasons: [...new Set([season, ...seasons.map((s) => s.season)])],
    attendance: { attended: attendance?.attended ?? 0, recorded: attendance?.recorded ?? 0, rate: attendance?.rate ?? null, history },
    feedback,
    feedbackByCategory: Object.values(
      feedback.reduce<Record<string, { category: string; average: number; count: number; latest: string }>>((acc, f) => {
        const a = (acc[f.category] ??= { category: f.category, average: 0, count: 0, latest: f.note });
        if (f.rating) { a.average = (a.average * a.count + f.rating) / (a.count + 1); a.count += 1; }
        return acc;
      }, {}),
    ).map((c) => ({ ...c, average: Math.round(c.average * 10) / 10 })),
    virtues: VIRTUES.map((v) => ({ virtue: v, average: byVirtue.get(v)?.average ?? 0, entries: byVirtue.get(v)?.entries ?? 0 })),
    virtueTrend,
    awards,
    injuries,
  });
});

const feedbackInput = z.object({
  sessionId: z.number().int().nullable().optional(),
  category: z.string().trim().min(2).max(40),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  note: z.string().max(2000).default(""),
  visibleToParent: z.boolean().default(true),
});

playerRoutes.post("/players/:id/feedback", async (req, res) => {
  const user = me(req);
  requireStaff(user);
  const p = await requirePlayer(user, Number(req.params.id));
  await requirePermission(user, "feedback.write", p.intramuralId);
  const f = feedbackInput.parse(req.body);
  if (f.sessionId) {
    const sess = await one<{ intramuralId: number }>(`SELECT intramural_id AS "intramuralId" FROM sessions WHERE id = $1`, [f.sessionId]);
    if (!sess || sess.intramuralId !== p.intramuralId) throw new HttpError(400, "That session is not in this intramural");
  }
  const row = await one(
    `INSERT INTO coach_feedback (player_id, session_id, category, rating, note, coach_id, visible_to_parent)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [p.id, f.sessionId ?? null, f.category, f.rating ?? null, f.note, user.id, f.visibleToParent],
  );
  res.status(201).json(row);
});

const virtueInput = z.object({
  sessionId: z.number().int().nullable().optional(),
  scores: z.partialRecord(z.enum(["temperance", "wisdom", "fortitude", "justice", "teamwork", "discipline"]), z.number().int().min(1).max(10)),
});

playerRoutes.post("/players/:id/virtues", async (req, res) => {
  const user = me(req);
  requireStaff(user);
  const p = await requirePlayer(user, Number(req.params.id));
  await requirePermission(user, "virtues.score", p.intramuralId);
  const { sessionId, scores } = virtueInput.parse(req.body);
  if (sessionId) {
    const sess = await one<{ intramuralId: number }>(`SELECT intramural_id AS "intramuralId" FROM sessions WHERE id = $1`, [sessionId]);
    if (!sess || sess.intramuralId !== p.intramuralId) throw new HttpError(400, "That session is not in this intramural");
  }
  const entries = Object.entries(scores);
  if (!entries.length) throw new HttpError(400, "Score at least one virtue");
  const season = seasonOf(today());
  for (const [virtue, score] of entries) {
    await query(`INSERT INTO virtue_scores (player_id, session_id, virtue, score, season, recorded_by) VALUES ($1,$2,$3,$4,$5,$6)`, [
      p.id, sessionId ?? null, virtue, score, season, user.id,
    ]);
  }
  res.status(201).json({ saved: entries.length });
});

playerRoutes.post("/players/:id/injuries", async (req, res) => {
  res.status(201).json(await reportInjury(me(req), injuryInput.parse({ ...req.body, playerId: Number(req.params.id) })));
});

/** A parent confirms they have seen an injury alert. */
playerRoutes.post("/injuries/:id/acknowledge", async (req, res) => {
  const user = me(req);
  const j = await one(`SELECT player_id AS "playerId" FROM injuries WHERE id = $1`, [Number(req.params.id)]);
  if (!j) throw new HttpError(404, "Not found");
  await requirePlayer(user, j.playerId);
  if (user.role !== "parent") throw new HttpError(403, "Only the child's parent acknowledges this");
  await query(`UPDATE injuries SET parent_acknowledged_at = coalesce(parent_acknowledged_at, now()) WHERE id = $1`, [Number(req.params.id)]);
  res.json({ ok: true });
});

// ---- attendance ---------------------------------------------------------------------

/** The roll call for one session: every active player with their status. */
playerRoutes.get("/sessions/:id/attendance", async (req, res) => {
  const user = me(req);
  requireStaff(user);
  const s = await one(`SELECT intramural_id AS "intramuralId" FROM sessions WHERE id = $1`, [Number(req.params.id)]);
  if (!s) throw new HttpError(404, "That session does not exist");
  const ref = await requirePermission(user, "roster.view", s.intramuralId);
  const scopedAgeGroups = coachAgeGroups(user, s.intramuralId) ?? [];
  const rows = await query(
    `SELECT p.id AS "playerId", p.first_name AS "firstName", p.last_name AS "lastName", p.category, p.team,
            a.status, a.checked_in_at AS "checkedInAt", a.recorded_at AS "recordedAt"
       FROM players p LEFT JOIN attendance a ON a.player_id = p.id AND a.session_id = $1
      WHERE p.intramural_id = $2 AND (p.active OR a.status IS NOT NULL)
        AND (cardinality($3::text[]) = 0 OR p.category = ANY($3::text[]))
      ORDER BY p.category, p.first_name`,
    [Number(req.params.id), s.intramuralId, scopedAgeGroups],
  );
  res.json({ canTake: can(user, "attendance.take", ref), entries: rows });
});

playerRoutes.put("/sessions/:id/attendance", async (req, res) => {
  res.json(await recordAttendance(me(req), attendanceInput.parse({ ...req.body, sessionId: Number(req.params.id) })));
});

export { requireSee };

/**
 * Emergency / Injury info for one player: medical notes and every way to reach
 * a parent right now. Safety-critical: any active coach in this intramural &
 * age group (and admins) can view it.
 */
playerRoutes.get("/players/:id/emergency", async (req, res) => {
  const user = me(req);
  requireStaff(user);
  const p = await requirePlayer(user, Number(req.params.id));
  await requirePermission(user, "roster.view", p.intramuralId);
  const player = await one(
    `SELECT p.id, p.first_name AS "firstName", p.last_name AS "lastName", p.category, p.medical_notes AS "medicalNotes",
            p.guardian_name AS "guardianName", p.guardian_phone AS "guardianPhone", p.guardian_email AS "guardianEmail",
            i.name AS "intramuralName", i.coordinator_name AS "coordinatorName"
       FROM players p JOIN intramurals i ON i.id = p.intramural_id WHERE p.id = $1`,
    [p.id],
  );
  const parents = await query(
    `SELECT u.name, u.phone, u.email FROM parent_children pc JOIN users u ON u.id = pc.parent_id
      WHERE pc.player_id = $1 AND pc.verified_at IS NOT NULL ORDER BY u.name`,
    [p.id],
  );
  const injuries = await query(
    `SELECT severity, body_part AS "bodyPart", description, created_at AS "createdAt" FROM injuries
      WHERE player_id = $1 ORDER BY created_at DESC LIMIT 3`,
    [p.id],
  );
  // One list of numbers to call, the registration contact first, without duplicates.
  const contacts: { name: string; phone: string }[] = [];
  if (player.guardianPhone) contacts.push({ name: player.guardianName || "Parent", phone: player.guardianPhone });
  for (const pa of parents) if (pa.phone && !contacts.some((c) => c.phone === pa.phone)) contacts.push({ name: pa.name, phone: pa.phone });
  res.json({ ...player, contacts, parents, recentInjuries: injuries });
});


// ---- virtue team: the parent picks, an admin connects ---------------------------------------------

async function virtueTeams(intramuralId: number) {
  const im = await one<{ hasVirtueTeams: boolean; teams: { id: string; name: string; color: string }[]; name: string }>(
    `SELECT has_virtue_teams AS "hasVirtueTeams", teams, name FROM intramurals WHERE id = $1`,
    [intramuralId],
  );
  if (!im?.hasVirtueTeams) throw new HttpError(400, "Virtue teams are only used at Rafiki Classical");
  return im;
}

/** Parent chooses a team for their child; it waits for an admin to confirm. */
playerRoutes.put("/players/:id/team-request", async (req, res) => {
  const user = me(req);
  if (user.role !== "parent" || user.previewBy) throw new HttpError(403, "Only the child's parent can choose a team");
  const p = await requirePlayer(user, Number(req.params.id));
  const im = await virtueTeams(p.intramuralId);
  const { team } = z.object({ team: z.string().max(40) }).parse(req.body);
  const chosen = im.teams.find((t) => t.id === team);
  if (!chosen) throw new HttpError(400, "Choose one of the four virtue teams");
  const row = await one<{ firstName: string; team: string }>(
    `UPDATE players SET requested_team = $2, requested_team_at = now() WHERE id = $1 RETURNING first_name AS "firstName", team`,
    [p.id, team],
  );
  if (row && row.team !== team) {
    await notify(await parentApprovers(p.intramuralId), {
      kind: "approval",
      title: `${row.firstName}'s parent chose the ${chosen.name} team`,
      body: "Confirm or change it in the Players tab.",
      link: `/i/${p.intramuralId}/players`,
    });
  } else if (row) {
    await query(`UPDATE players SET requested_team = '', requested_team_at = NULL WHERE id = $1`, [p.id]);
  }
  res.json({ ok: true, requestedTeam: row && row.team !== team ? team : null });
});

/** Admin: every child at this school waiting for a team decision. */
playerRoutes.get("/intramurals/:id/team-requests", async (req, res) => {
  const user = me(req);
  requireStaff(user);
  const id = Number(req.params.id);
  await requirePermission(user, "players.register", id);
  res.json(
    await query(
      `SELECT p.id, p.first_name AS "firstName", p.last_name AS "lastName", p.category, p.team,
              p.requested_team AS "requestedTeam", p.requested_team_at AS "requestedAt"
         FROM players p WHERE p.intramural_id = $1 AND p.active AND p.requested_team <> ''
        ORDER BY p.requested_team_at`,
      [id],
    ),
  );
});

/** Admin connects the child to a team (the parent's choice, or another), or declines the choice. */
playerRoutes.post("/players/:id/team-request/decide", async (req, res) => {
  const user = me(req);
  requireStaff(user);
  const p = await requirePlayer(user, Number(req.params.id));
  await requirePermission(user, "players.register", p.intramuralId);
  const im = await virtueTeams(p.intramuralId);
  const { team, decline } = z.object({ team: z.string().max(40).optional(), decline: z.boolean().optional() }).parse(req.body);
  const row = await one<{ firstName: string; requestedTeam: string }>(
    `SELECT first_name AS "firstName", requested_team AS "requestedTeam" FROM players WHERE id = $1`,
    [p.id],
  );
  if (decline) {
    await query(`UPDATE players SET requested_team = '', requested_team_at = NULL WHERE id = $1`, [p.id]);
    await notify(await parentsOf(p.id), {
      kind: "general",
      title: `${row!.firstName}'s team choice was not confirmed`,
      body: "The coordinator will place your child on a team. You can choose again from your child's page.",
      link: `/child/${p.id}`,
    });
    res.json({ ok: true, team: null });
    return;
  }
  const finalId = team || row!.requestedTeam;
  const chosen = im.teams.find((t) => t.id === finalId);
  if (!chosen) throw new HttpError(400, "Choose one of the four virtue teams");
  await query(`UPDATE players SET team = $2, requested_team = '', requested_team_at = NULL WHERE id = $1`, [p.id, finalId]);
  await notify(await parentsOf(p.id), {
    kind: "general",
    title: `${row!.firstName} is on the ${chosen.name} team`,
    body: row!.requestedTeam && row!.requestedTeam !== finalId ? "The coordinator placed your child on a different team from the one you chose." : "",
    link: `/child/${p.id}`,
  });
  await audit(user.id, "virtue_team_set", { playerId: p.id, team: finalId });
  res.json({ ok: true, team: finalId });
});
