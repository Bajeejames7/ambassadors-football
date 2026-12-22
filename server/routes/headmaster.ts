import { Router } from "express";
import { z } from "zod";
import { HttpError, me, requireHeadmaster, requireSee, requireSuperAdmin, type Me } from "../auth.js";
import { one, query } from "../db.js";
import { notify } from "../lib/notify.js";
import { WEEKDAYS, formatTime12, sessionDayLabel, today, weekdayOf } from "../util.js";
import { ensureUpcomingSessions } from "./intramurals.js";

/**
 * Read-only single-school portal for school headmasters.
 * Strictly bound to users.headmaster_intramural_id; never exposes other schools
 * or write controls.
 */
export const headmasterRoutes = Router();

/** Parts of the school page a Super Admin can show or hide for a school's headmaster. */
export const HEADMASTER_SECTIONS = ["summary", "attendance", "sessions", "reports", "virtues", "updates"] as const;
type Section = (typeof HEADMASTER_SECTIONS)[number];

const MESSAGE_COLUMNS = `id, author_name AS "authorName", author_title AS "authorTitle",
  from_headmaster AS "fromHeadmaster", title, body, created_at AS "createdAt"`;

function listMessages(intramuralId: number) {
  return query(
    `SELECT ${MESSAGE_COLUMNS} FROM headmaster_messages WHERE intramural_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [intramuralId],
  );
}

const messageInput = z.object({
  title: z.string().trim().max(120).default(""),
  body: z.string().trim().min(1, "Write a message").max(4000),
});

async function postMessage(user: Me, intramuralId: number, fromHeadmaster: boolean, raw: unknown) {
  const m = messageInput.parse(raw);
  return one(
    `INSERT INTO headmaster_messages (intramural_id, author_id, author_name, author_title, from_headmaster, title, body)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${MESSAGE_COLUMNS}`,
    [intramuralId, user.id, user.name, user.positionTitle, fromHeadmaster, m.title, m.body],
  );
}

/** Coordinators and Super Admins talk to the headmaster; ordinary coaches do not. */
function requireCoordinator(user: Me, intramuralId: number): void {
  if (user.isSuperAdmin) return;
  if (user.status === "active" && user.intramuralRoles[intramuralId] === "coordinator") return;
  throw new HttpError(403, "Only the intramural coordinator or a Super Admin can message the headmaster");
}

// Headmaster -> coordinators
headmasterRoutes.post("/headmaster/messages", async (req, res) => {
  const user = me(req);
  const intramuralId = requireHeadmaster(user);
  const msg = await postMessage(user, intramuralId, true, req.body);
  let to = (
    await query<{ id: number }>(
      `SELECT ui.user_id AS id FROM user_intramurals ui JOIN users u ON u.id = ui.user_id
        WHERE ui.intramural_id = $1 AND ui.intramural_role = 'coordinator' AND u.status = 'active'`,
      [intramuralId],
    )
  ).map((r) => r.id);
  if (to.length === 0) {
    // No coordinator yet: the Super Admins get it instead, so it is never lost.
    to = (await query<{ id: number }>(`SELECT id FROM users WHERE role IN ('super_admin', 'admin') AND status = 'active'`)).map((r) => r.id);
  }
  await notify(to, {
    kind: "update",
    title: `Headmaster: ${msg!.title || "New message"}`,
    body: String(msg!.body).slice(0, 300),
    link: `/i/${intramuralId}/headmaster`,
    authorName: user.name,
    authorTitle: user.positionTitle,
  });
  res.status(201).json(msg);
});

// Coordinators (and Super Admins) <-> headmaster, from the school page
headmasterRoutes.get("/intramurals/:id/headmaster", async (req, res) => {
  const user = me(req);
  const id = Number(req.params.id);
  await requireSee(user, id);
  requireCoordinator(user, id);
  const [school, headmasters, messages] = await Promise.all([
    one<{ sections: string[] }>(`SELECT headmaster_sections AS sections FROM intramurals WHERE id = $1`, [id]),
    query(`SELECT id, name, position_title AS "positionTitle", status FROM users WHERE role = 'headmaster' AND headmaster_intramural_id = $1 ORDER BY name`, [id]),
    listMessages(id),
  ]);
  res.json({ sections: school?.sections ?? HEADMASTER_SECTIONS, allSections: HEADMASTER_SECTIONS, headmasters, messages, canEditSections: user.isSuperAdmin });
});

headmasterRoutes.post("/intramurals/:id/headmaster/messages", async (req, res) => {
  const user = me(req);
  const id = Number(req.params.id);
  await requireSee(user, id);
  requireCoordinator(user, id);
  const msg = await postMessage(user, id, false, req.body);
  const heads = await query<{ id: number }>(
    `SELECT id FROM users WHERE role = 'headmaster' AND headmaster_intramural_id = $1 AND status = 'active'`,
    [id],
  );
  await notify(heads.map((h) => h.id), {
    kind: "update",
    title: msg!.title ? String(msg!.title) : "New update from the coordinator",
    body: String(msg!.body).slice(0, 300),
    link: "/",
    authorName: user.name,
    authorTitle: user.positionTitle,
  });
  res.status(201).json(msg);
});

headmasterRoutes.delete("/headmaster-messages/:mid", async (req, res) => {
  const user = me(req);
  const row = await one<{ authorId: number | null; intramuralId: number }>(
    `SELECT author_id AS "authorId", intramural_id AS "intramuralId" FROM headmaster_messages WHERE id = $1`,
    [Number(req.params.mid)],
  );
  if (!row) throw new HttpError(404, "Message not found");
  if (row.authorId !== user.id && !user.isSuperAdmin) throw new HttpError(403, "You can only delete your own messages");
  await query(`DELETE FROM headmaster_messages WHERE id = $1`, [Number(req.params.mid)]);
  res.json({ ok: true });
});

// Super Admin: which sections this school's headmaster sees
headmasterRoutes.put("/intramurals/:id/headmaster/sections", async (req, res) => {
  const user = me(req);
  requireSuperAdmin(user);
  const id = Number(req.params.id);
  const { sections } = z.object({ sections: z.array(z.enum(HEADMASTER_SECTIONS)) }).parse(req.body);
  const row = await one<{ sections: string[] }>(
    `UPDATE intramurals SET headmaster_sections = $2 WHERE id = $1 RETURNING headmaster_sections AS sections`,
    [id, [...new Set(sections)]],
  );
  if (!row) throw new HttpError(404, "School not found");
  res.json({ sections: row.sections });
});

headmasterRoutes.get("/headmaster/overview", async (req, res) => {
  const user = me(req);
  const intramuralId = requireHeadmaster(user);

  const row = await one(
    `SELECT i.id, i.slug, i.name, i.short_code AS "shortCode", i.kind, i.color, i.logo,
            i.coordinator_name AS "coordinatorName", i.program_mode AS "programMode",
            i.has_virtue_teams AS "hasVirtueTeams", i.session_weekday AS "sessionWeekday",
            to_char(i.session_start, 'HH24:MI') AS "sessionStart",
            to_char(i.session_end, 'HH24:MI') AS "sessionEnd",
            i.location, i.dress_code AS "dressCode", i.requirements, i.teams, i.categories,
            to_char(i.term_start, 'YYYY-MM-DD') AS "termStart",
            to_char(i.term_end, 'YYYY-MM-DD') AS "termEnd",
            coalesce(pc.term_label, '') AS "termLabel",
            i.headmaster_sections AS "headmasterSections",
            c.name AS "countryName", c.currency, c.time_zone AS "timeZone"
       FROM intramurals i
       JOIN countries c ON c.id = i.country_id
       LEFT JOIN payment_configs pc ON pc.intramural_id = i.id
      WHERE i.id = $1 AND NOT i.archived`,
    [intramuralId],
  );
  if (!row) throw new HttpError(404, "Your assigned school was not found");
  await ensureUpcomingSessions(intramuralId);

  const sections = new Set<Section>((row.headmasterSections as Section[] | null) ?? HEADMASTER_SECTIONS);
  const show = (s: Section) => sections.has(s);
  const messages = await listMessages(intramuralId);
  const hasVirtueTeams = Boolean(row.hasVirtueTeams);
  const teams = hasVirtueTeams ? ((row.teams as { id: string; name: string; color: string }[]) ?? []) : [];
  const yearStart = `${today(row.timeZone).slice(0, 4)}-01-01`;

  const [summaryRow, byAgeGroupRaw, recentSessionsRaw, virtuePoints, recentReports, updates] = await Promise.all([
    one(
      `SELECT (SELECT count(*)::int FROM players WHERE intramural_id = $1 AND active) AS "totalPlayers",
              (SELECT count(*)::int FROM user_intramurals ui JOIN users u ON u.id = ui.user_id
                WHERE ui.intramural_id = $1 AND u.role IN ('super_admin', 'admin', 'coach') AND u.status = 'active') AS "totalCoaches",
              (SELECT count(DISTINCT s.id)::int FROM sessions s
                WHERE s.intramural_id = $1 AND NOT s.cancelled AND s.date <= current_date AND s.date >= $2::date) AS "sessionsHeld",
              (SELECT count(*)::int FROM sessions s
                WHERE s.intramural_id = $1 AND NOT s.cancelled AND s.date > current_date AND s.date <= current_date + 35) AS "upcomingSessions",
              (SELECT round(100.0 * count(*) FILTER (WHERE a.status IN ('present', 'late')) / nullif(count(*), 0))::int
                 FROM attendance a JOIN sessions s ON s.id = a.session_id
                WHERE s.intramural_id = $1 AND NOT s.cancelled AND s.date >= current_date - 90) AS "attendanceRate",
              (SELECT count(*)::int FROM injuries j JOIN players p ON p.id = j.player_id
                WHERE p.intramural_id = $1 AND j.created_at >= now() - interval '30 days') AS "recentInjuries",
              (SELECT count(*)::int FROM character_awards WHERE intramural_id = $1 AND week_of >= $2::date) AS "awardsCount"`,
      [intramuralId, yearStart],
    ),
    query(
      `SELECT coalesce(nullif(p.category, ''), 'Unassigned') AS "ageGroup",
              count(DISTINCT p.id)::int AS players,
              count(a.*) FILTER (WHERE s.id IS NOT NULL AND a.status IN ('present', 'late'))::int AS present,
              count(a.*) FILTER (WHERE s.id IS NOT NULL AND a.status = 'absent')::int AS absent,
              count(a.*) FILTER (WHERE s.id IS NOT NULL AND a.status = 'excused')::int AS excused,
              count(a.*) FILTER (WHERE s.id IS NOT NULL)::int AS recorded,
              round(100.0 * count(a.*) FILTER (WHERE s.id IS NOT NULL AND a.status IN ('present', 'late')) / nullif(count(a.*) FILTER (WHERE s.id IS NOT NULL), 0))::int AS rate
         FROM players p
         LEFT JOIN attendance a ON a.player_id = p.id
         LEFT JOIN sessions s ON s.id = a.session_id AND NOT s.cancelled AND s.date >= current_date - 90
        WHERE p.intramural_id = $1 AND p.active
        GROUP BY 1
        ORDER BY 1`,
      [intramuralId],
    ),
    query(
      `SELECT s.id, to_char(s.date, 'YYYY-MM-DD') AS date, to_char(s.end_date, 'YYYY-MM-DD') AS "endDate",
              s.kind, s.title, s.opponent,
              to_char(s.start_time, 'HH24:MI') AS "startTime", to_char(s.end_time, 'HH24:MI') AS "endTime",
              s.location,
              count(a.*) FILTER (WHERE a.status IN ('present', 'late'))::int AS present,
              count(a.*) FILTER (WHERE a.status = 'present')::int AS "presentCount",
              count(a.*) FILTER (WHERE a.status = 'late')::int AS "lateCount",
              count(a.*) FILTER (WHERE a.status = 'absent')::int AS absent,
              count(a.*) FILTER (WHERE a.status = 'excused')::int AS excused,
              count(a.*)::int AS recorded,
              round(100.0 * count(a.*) FILTER (WHERE a.status IN ('present', 'late')) / nullif(count(a.*), 0))::int AS rate
         FROM sessions s
         LEFT JOIN attendance a ON a.session_id = s.id
        WHERE s.intramural_id = $1 AND NOT s.cancelled AND s.date <= current_date
        GROUP BY s.id
        ORDER BY s.date DESC, s.start_time DESC
        LIMIT 15`,
      [intramuralId],
    ),
    hasVirtueTeams
      ? query<{ team: string; points: number; today: number; week: number }>(
          `SELECT team, coalesce(sum(points), 0)::int AS points,
                  coalesce(sum(points) FILTER (WHERE (created_at AT TIME ZONE 'Africa/Nairobi')::date = (now() AT TIME ZONE 'Africa/Nairobi')::date), 0)::int AS today,
                  coalesce(sum(points) FILTER (WHERE (created_at AT TIME ZONE 'Africa/Nairobi')::date >= date_trunc('week', now() AT TIME ZONE 'Africa/Nairobi')::date), 0)::int AS week
             FROM tally_events
            WHERE intramural_id = $1 AND kind = 'virtue_points' AND created_at >= $2::date
            GROUP BY team`,
          [intramuralId, yearStart],
        )
      : Promise.resolve([]),
    query(
      `SELECT r.id, r.session_id AS "sessionId", to_char(s.date, 'YYYY-MM-DD') AS "sessionDate", s.kind,
              r.age_group AS "ageGroup", r.present_count AS "presentCount", r.roster_count AS "rosterCount",
              r.attendance_summary AS "attendanceSummary", r.player_progress AS "playerProgress",
              r.pitch_notes AS "pitchNotes", r.created_at AS "createdAt",
              u.name AS coach, u.position_title AS "coachTitle"
         FROM session_reports r
         JOIN sessions s ON s.id = r.session_id
         LEFT JOIN users u ON u.id = r.coach_id
        WHERE s.intramural_id = $1
        ORDER BY r.created_at DESC
        LIMIT 20`,
      [intramuralId],
    ),
    query(
      `SELECT id, author_name AS "authorName", author_title AS "authorTitle",
              audience, title, body, urgent, created_at AS "createdAt"
         FROM team_updates
        WHERE intramural_id = $1
        ORDER BY created_at DESC
        LIMIT 20`,
      [intramuralId],
    ),
  ]);

  let virtueStandings: { id: string; name: string; color: string; points: number; today: number; week: number }[] | null = null;
  if (hasVirtueTeams) {
    const pts = new Map(virtuePoints.map((v) => [v.team, v]));
    virtueStandings = teams
      .map((t) => ({ ...t, points: Number(pts.get(t.id)?.points ?? 0), today: Number(pts.get(t.id)?.today ?? 0), week: Number(pts.get(t.id)?.week ?? 0) }))
      .sort((a, b) => b.points - a.points);
  }

  const byAgeGroup = byAgeGroupRaw.map((g) => ({
    ageGroup: g.ageGroup,
    players: Number(g.players ?? 0),
    present: Number(g.present ?? 0),
    attended: Number(g.present ?? 0),
    absent: Number(g.absent ?? 0),
    excused: Number(g.excused ?? 0),
    recorded: Number(g.recorded ?? 0),
    rate: g.rate ?? null,
    attendanceRate: g.rate ?? null,
  }));

  const recentSessions = recentSessionsRaw.map((s) => ({
    ...s,
    absentCount: Number(s.absent ?? 0),
    excusedCount: Number(s.excused ?? 0),
    recordedCount: Number(s.recorded ?? 0),
    total: Number(s.recorded ?? 0),
    dayLabel: WEEKDAYS[weekdayOf(s.date)],
    timeLabel: `${formatTime12(s.startTime)} – ${formatTime12(s.endTime)}`,
  }));

  const activePlayers = Number(summaryRow?.totalPlayers ?? 0);
  const sessionsHeld = Number(summaryRow?.sessionsHeld ?? 0);
  const attendanceRate = summaryRow?.attendanceRate ?? null;
  const upcomingSessions = Number(summaryRow?.upcomingSessions ?? 0);

  const hidden = <T,>(s: Section, v: T, empty: T) => (show(s) ? v : empty);
  const { headmasterSections: _hs, ...school } = row;
  res.json({
    sections: [...sections],
    messages,
    intramural: {
      ...school,
      hasVirtueTeams,
      teams,
      dayLabel: sessionDayLabel(row.sessionWeekday),
    },
    kpis: hidden("summary", { activePlayers, sessionsHeld, attendanceRate, upcomingSessions }, null),
    summary: hidden("summary", {
      totalPlayers: activePlayers,
      totalCoaches: Number(summaryRow?.totalCoaches ?? 0),
      sessionsHeld,
      upcomingSessions,
      attendanceRate,
      recentInjuries: Number(summaryRow?.recentInjuries ?? 0),
      awardsCount: Number(summaryRow?.awardsCount ?? 0),
    }, null),
    byAgeGroup: hidden("attendance", byAgeGroup, []),
    attendanceByAgeGroup: hidden("attendance", byAgeGroup, []),
    recentSessions: hidden("sessions", recentSessions, []),
    virtueStandings: hidden("virtues", virtueStandings, null),
    recentReports: hidden("reports", recentReports, []),
    updates: hidden("updates", updates, []),
  });
});
