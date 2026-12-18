import { Router } from "express";
import { HttpError, me, requireHeadmaster } from "../auth.js";
import { one, query } from "../db.js";
import { WEEKDAYS, formatTime12, sessionDayLabel, today, weekdayOf } from "../util.js";
import { ensureUpcomingSessions } from "./intramurals.js";

/**
 * Read-only single-school portal for school headmasters.
 * Strictly bound to users.headmaster_intramural_id; never exposes other schools
 * or write controls.
 */
export const headmasterRoutes = Router();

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
            c.name AS "countryName", c.currency, c.time_zone AS "timeZone"
       FROM intramurals i
       JOIN countries c ON c.id = i.country_id
       LEFT JOIN payment_configs pc ON pc.intramural_id = i.id
      WHERE i.id = $1 AND NOT i.archived`,
    [intramuralId],
  );
  if (!row) throw new HttpError(404, "Your assigned school was not found");
  await ensureUpcomingSessions(intramuralId);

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
      ? query<{ team: string; points: number }>(
          `SELECT team, coalesce(sum(points), 0)::int AS points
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

  let virtueStandings: { id: string; name: string; color: string; points: number }[] | null = null;
  if (hasVirtueTeams) {
    const pts = new Map(virtuePoints.map((v) => [v.team, Number(v.points)]));
    virtueStandings = teams
      .map((t) => ({ ...t, points: pts.get(t.id) ?? 0 }))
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

  res.json({
    intramural: {
      ...row,
      hasVirtueTeams,
      teams,
      dayLabel: sessionDayLabel(row.sessionWeekday),
    },
    kpis: {
      activePlayers,
      sessionsHeld,
      attendanceRate,
      upcomingSessions,
    },
    summary: {
      totalPlayers: activePlayers,
      totalCoaches: Number(summaryRow?.totalCoaches ?? 0),
      sessionsHeld,
      upcomingSessions,
      attendanceRate,
      recentInjuries: Number(summaryRow?.recentInjuries ?? 0),
      awardsCount: Number(summaryRow?.awardsCount ?? 0),
    },
    byAgeGroup,
    attendanceByAgeGroup: byAgeGroup,
    recentSessions,
    virtueStandings,
    recentReports,
    updates,
  });
});
