import type { CSSProperties } from "react";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, CalendarDays, ClipboardList, Eye, LoaderCircle, MapPin, Megaphone, Send, Shield, Trash2, Users } from "lucide-react";
import { api } from "../lib/api";
import { cached } from "../lib/offline";
import {
  dateRange,
  dateTime12,
  formatAuthor,
  hasVirtueTeams,
  sessionLabel,
  shortDate,
  time12,
  WEEKDAYS,
} from "../lib/format";
import { cssPhoto, photoForSchool } from "../lib/photos";
import { Crest, Empty, ErrorNote, Notice, SectionTitle, Spinner } from "../components/ui";
import type { IntramuralRequirements } from "../lib/queries";

interface HeadmasterIntramural {
  id: number;
  slug?: string;
  name: string;
  shortCode: string;
  color: string;
  logo?: string;
  city?: string | null;
  countryName?: string | null;
  location?: string | null;
  dressCode?: string | null;
  sessionWeekday?: number | null;
  sessionStart?: string | null;
  sessionEnd?: string | null;
  termLabel?: string | null;
  termStart?: string | null;
  termEnd?: string | null;
  hasVirtueTeams?: boolean;
  requirements?: IntramuralRequirements | null;
}

interface AgeGroupRow {
  ageGroup: string;
  players?: number;
  present: number;
  absent?: number;
  excused?: number;
  recorded?: number;
  rate: number | null;
}

interface VirtueStanding {
  id: string;
  name: string;
  color: string;
  points: number;
  sportsmanship?: number;
  today?: number;
  week?: number;
}

interface RecentSession {
  id: number;
  date: string;
  endDate?: string | null;
  kind?: string;
  title?: string;
  dayLabel?: string;
  present: number;
  absent?: number;
  excused?: number;
  total?: number;
  recorded?: number;
  rate: number | null;
}

interface CoachReport {
  id: number;
  sessionDate: string;
  ageGroup?: string | null;
  presentCount: number;
  rosterCount: number;
  attendanceSummary?: string | null;
  playerProgress?: string | null;
  pitchNotes?: string | null;
  coach?: string | null;
  coachTitle?: string | null;
  createdAt: string;
}

interface ProgramUpdate {
  id: number;
  authorName?: string | null;
  authorTitle?: string | null;
  audience?: string;
  title: string;
  body: string;
  urgent?: boolean;
  createdAt: string;
}

export interface HeadmasterMessage {
  id: number;
  authorName: string;
  authorTitle: string;
  fromHeadmaster: boolean;
  title: string;
  body: string;
  createdAt: string;
}

interface HeadmasterOverview {
  sections?: string[];
  messages?: HeadmasterMessage[];
  intramural: HeadmasterIntramural;
  kpis: {
    activePlayers: number;
    sessionsHeld: number;
    attendanceRate: number | null;
    upcomingSessions: number;
  };
  attendanceByAgeGroup?: AgeGroupRow[];
  virtueStandings?: VirtueStanding[] | null;
  recentSessions?: RecentSession[];
  recentReports?: CoachReport[];
  updates?: ProgramUpdate[];
}

export function HeadmasterHome() {
  const q = useQuery({
    queryKey: ["headmaster-overview"],
    queryFn: () => cached<HeadmasterOverview>("/headmaster/overview"),
  });

  if (q.isLoading) return <Spinner label="Loading school overview…" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.intramural) return <Empty>No school is assigned to your Headmaster account yet. Contact Ambassadors Football administration.</Empty>;

  const data = q.data;
  const school = data.intramural;
  const kpis = data.kpis ?? { activePlayers: 0, sessionsHeld: 0, attendanceRate: null, upcomingSessions: 0 };
  const sections = new Set(data.sections ?? ["summary", "attendance", "sessions", "reports", "virtues", "updates"]);
  const show = (s: string) => sections.has(s);
  const ageGroups = data.attendanceByAgeGroup ?? [];
  const showVirtues = school.hasVirtueTeams === true && hasVirtueTeams(school) && Array.isArray(data.virtueStandings) && data.virtueStandings.length > 0;
  const virtueStandings = showVirtues ? [...data.virtueStandings!].sort((a, b) => b.points - a.points) : [];
  const maxVirtuePoints = Math.max(1, ...virtueStandings.map((v) => v.points));
  const recentSessions = data.recentSessions ?? [];
  const recentReports = data.recentReports ?? [];
  const updates = data.updates ?? [];
  const req = school.requirements ?? {};
  const reqRows = [
    req.kit || school.dressCode ? ["Kit & uniform", req.kit || school.dressCode!] : null,
    req.gearRules ? ["Gear & hydration", req.gearRules] : null,
    req.arrivalTime ? ["Arrival & dismissal", req.arrivalTime] : null,
    req.fieldRules ? ["Field rules", req.fieldRules] : null,
  ].filter(Boolean) as [string, string][];

  const scheduleLine =
    school.sessionWeekday != null && school.sessionStart && school.sessionEnd
      ? `${WEEKDAYS[school.sessionWeekday]}s · ${time12(school.sessionStart)} – ${time12(school.sessionEnd)}`
      : null;

  const termSummary =
    school.termLabel ||
    (school.termStart && school.termEnd ? `${shortDate(school.termStart)} – ${shortDate(school.termEnd)}` : null);

  return (
    <div className="grid gap-1">
      {/* Hero header card */}
      <section
        aria-label="School overview"
        className="relative mb-4 overflow-hidden rounded-[26px] px-4 pb-5 pt-7 text-white ring-1 ring-white/15 sm:px-6 sm:pt-8"
        style={{
          backgroundColor: "#0F2147",
          backgroundImage: `linear-gradient(135deg, rgba(15, 33, 71, 0.92), rgba(15, 33, 71, 0.78)), ${cssPhoto(photoForSchool(school.name))}, var(--hero-url, none)`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        } as CSSProperties}
      >
        <svg className="pointer-events-none absolute -right-12 -top-8 h-48 w-48 opacity-[0.09]" viewBox="0 0 200 200" aria-hidden>
          <circle cx="100" cy="100" r="68" fill="none" stroke="white" strokeWidth="3" />
          <line x1="100" y1="0" x2="100" y2="200" stroke="white" strokeWidth="3" />
          <circle cx="100" cy="100" r="4" fill="white" />
        </svg>

        <div className="relative flex flex-wrap items-start gap-3.5">
          <Crest i={{ logo: school.logo, shortCode: school.shortCode, color: school.color, name: school.name }} size={56} />
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold tracking-wide text-white ring-1 ring-white/25">
              <Eye className="h-3.5 w-3.5" aria-hidden /> Headmaster Portal
            </span>
            <h1 className="display mt-2.5 text-[2rem] leading-tight sm:text-[2.5rem]">{school.name}</h1>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-white/85">
              {(school.city || school.countryName) && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  {[school.city, school.countryName].filter(Boolean).join(", ")}
                </span>
              )}
              {school.location && (
                <span className="inline-flex items-center gap-1">
                  <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  {school.location}
                </span>
              )}
              {scheduleLine && (
                <span className="inline-flex items-center gap-1">
                  <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  {scheduleLine}
                </span>
              )}
            </div>
            {termSummary && (
              <p className="mt-2 text-xs font-semibold uppercase tracking-wider text-white/75">
                Current term: {termSummary}
              </p>
            )}
          </div>
        </div>

        {(reqRows.length > 0 || req.notes) && (
          <div className="relative mt-4 rounded-2xl bg-white/10 p-3.5 text-sm backdrop-blur-sm ring-1 ring-white/15">
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-white/80">
              <ClipboardList className="h-3.5 w-3.5" aria-hidden /> Programme requirements
            </p>
            <dl className="grid gap-1.5 sm:grid-cols-2">
              {reqRows.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-white/70">{k}</dt>
                  <dd className="font-medium text-white">{v}</dd>
                </div>
              ))}
            </dl>
            {req.notes && <p className="mt-2 text-xs text-white/80">{req.notes}</p>}
          </div>
        )}
      </section>

      <MessageBoard
        messages={data.messages ?? []}
        postTo="/headmaster/messages"
        refreshKey={["headmaster-overview"]}
        mine={(m) => m.fromHeadmaster}
        title="Messages with the coordinator"
        hint="Post an update for the intramural coordinator. They get a notification, and their updates to you show here."
      />

      {show("summary") && (<>
      {/* KPI stat strip */}
      <section aria-label="Key indicators" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="sheet !p-4">
          <p className="text-xs font-semibold text-slate">Active players</p>
          <p className="display mt-1 text-[2rem] text-navy">{kpis.activePlayers}</p>
        </div>
        <div className="sheet !p-4">
          <p className="text-xs font-semibold text-slate">Sessions held</p>
          <p className="display mt-1 text-[2rem] text-navy">{kpis.sessionsHeld}</p>
        </div>
        <div className="sheet !p-4">
          <p className="text-xs font-semibold text-slate">Attendance rate</p>
          <p className="display mt-1 text-[2rem] text-good">
            {kpis.attendanceRate == null ? "—" : `${kpis.attendanceRate}%`}
          </p>
        </div>
        <div className="sheet !p-4">
          <p className="text-xs font-semibold text-slate">Upcoming sessions</p>
          <p className="display mt-1 text-[2rem] text-brand">{kpis.upcomingSessions}</p>
        </div>
      </section>

      {show("attendance") && (<>
      </>)}
      {/* Attendance breakdown by age group */}
      <SectionTitle>Attendance by age group</SectionTitle>
      {ageGroups.length === 0 ? (
        <Empty>Attendance records by age group will appear once sessions are logged.</Empty>
      ) : (
        <div className="sheet">
          {/* Mobile cards */}
          <ul className="grid gap-3 sm:hidden">
            {ageGroups.map((row) => {
              const pct = row.rate ?? 0;
              const recorded = row.recorded ?? row.present + (row.absent ?? 0) + (row.excused ?? 0);
              return (
                <li key={row.ageGroup} className="rounded-xl bg-page p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-bold text-navy">{row.ageGroup}</span>
                    <span className="display text-xl text-navy">{row.rate == null ? "—" : `${row.rate}%`}</span>
                  </div>
                  <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white ring-1 ring-line/60">
                    <div
                      className="h-full rounded-full bg-brand"
                      style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-slate">
                    {row.players != null ? `${row.players} players · ` : ""}
                    {row.present} present of {recorded} recorded
                  </p>
                </li>
              );
            })}
          </ul>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs text-slate">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Age group</th>
                  <th className="px-2 py-2 text-right font-semibold">Players</th>
                  <th className="px-2 py-2 text-right font-semibold">Present</th>
                  <th className="px-2 py-2 text-right font-semibold">Recorded</th>
                  <th className="w-44 pl-3 py-2 font-semibold">Attendance rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {ageGroups.map((row) => {
                  const pct = row.rate ?? 0;
                  const recorded = row.recorded ?? row.present + (row.absent ?? 0) + (row.excused ?? 0);
                  return (
                    <tr key={row.ageGroup}>
                      <td className="py-2.5 pr-3 font-bold text-navy">{row.ageGroup}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-ink">{row.players ?? "—"}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-ink">{row.present}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-slate">{recorded}</td>
                      <td className="pl-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-page">
                            <div
                              className="h-full rounded-full bg-brand"
                              style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                            />
                          </div>
                          <span className="w-11 text-right font-bold tabular-nums text-navy">
                            {row.rate == null ? "—" : `${row.rate}%`}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      </>)}
      {/* Virtue Team Standings — STRICTLY Rafiki Classical only */}
      {showVirtues && (
        <>
          <SectionTitle>Virtue team standings</SectionTitle>
          <div className="sheet">
            <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-slate">
              <Award className="h-4 w-4 text-warn" aria-hidden /> Rafiki Classical · Fortitude, Wisdom, Temperance & Justice
            </p>
            <ul className="grid gap-3">
              {virtueStandings.map((team) => (
                <li key={team.id}>
                  <div className="flex items-baseline justify-between gap-2 text-[15px] font-semibold">
                    <span className="flex items-center gap-2 text-navy">
                      <span className="h-3 w-3 rounded-full" style={{ backgroundColor: team.color }} aria-hidden />
                      {team.name}
                    </span>
                    <span className="display text-xl text-navy">
                      {team.points}
                      <span className="ml-1 font-sans text-xs font-semibold text-slate">pts</span>
                    </span>
                  </div>
                  <div className="mt-1 h-3 overflow-hidden rounded-full bg-page">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${(team.points / maxVirtuePoints) * 100}%`, backgroundColor: team.color }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-slate">Today +{team.today ?? 0} · This week +{team.week ?? 0}</p>
                  {team.sportsmanship != null && team.sportsmanship > 0 && (
                    <p className="mt-1 text-xs text-slate">Includes {team.sportsmanship} sportsmanship pts</p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      {show("sessions") && (<>
      {/* Recent session attendance summaries */}
      <SectionTitle>Recent session attendance</SectionTitle>
      {recentSessions.length === 0 ? (
        <Empty>No completed sessions recorded yet.</Empty>
      ) : (
        <ul className="sheet divide-y divide-line py-1">
          {recentSessions.map((s) => {
            const total = s.total ?? s.recorded ?? s.present + (s.absent ?? 0) + (s.excused ?? 0);
            return (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-navy">
                    {sessionLabel({ kind: s.kind ?? "training", title: s.title, dayLabel: s.dayLabel, date: s.date })}
                  </p>
                  <p className="text-sm text-slate">{dateRange(s.date, s.endDate)}</p>
                </div>
                <div className="flex items-center gap-3 text-right">
                  <div>
                    <p className="font-bold tabular-nums text-navy">
                      <Users className="mr-1 inline h-3.5 w-3.5 text-slate" aria-hidden />
                      {s.present}/{total}
                    </p>
                    <p className="text-xs text-slate">present</p>
                  </div>
                  <span className="chip bg-brand/10 text-brand">
                    {s.rate == null ? "—" : `${s.rate}%`}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {show("reports") && (<>
      </>)}
      {/* Coach post-session reports */}
      <SectionTitle>Recent coach reports</SectionTitle>
      {recentReports.length === 0 ? (
        <Empty>Post-session coach reports will appear here as coaches submit them.</Empty>
      ) : (
        <ul className="grid gap-3">
          {recentReports.map((r) => (
            <li key={r.id} className="sheet text-[15px]">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-bold text-navy">
                  {shortDate(r.sessionDate)}
                  {r.ageGroup ? ` · ${r.ageGroup}` : ""}
                </p>
                <p className="display text-2xl text-navy">
                  {r.presentCount}
                  <span className="text-slate">/{r.rosterCount}</span>
                </p>
              </div>
              <p className="text-xs font-semibold text-slate">
                {formatAuthor(r.coach, r.coachTitle) || "Coach"} · {dateTime12(r.createdAt)}
              </p>
              {r.attendanceSummary && <p className="mt-2 text-ink">{r.attendanceSummary}</p>}
              {r.playerProgress && (
                <div className="mt-2 rounded-xl bg-page p-3 text-sm">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate">Player progress</p>
                  <p className="mt-1 whitespace-pre-line text-ink">{r.playerProgress}</p>
                </div>
              )}
              {r.pitchNotes && (
                <p className="mt-2 text-sm text-slate">
                  <span className="font-semibold text-navy">Pitch notes:</span> {r.pitchNotes}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {show("updates") && (<>
      </>)}
      {/* School program updates & announcements */}
      <SectionTitle>School updates & announcements</SectionTitle>
      {updates.length === 0 ? (
        <Empty>No school announcements have been posted yet.</Empty>
      ) : (
        <ul className="grid gap-3">
          {updates.map((u) => (
            <li key={u.id} className={`sheet ${u.urgent ? "ring-2 ring-bad/50" : ""}`}>
              <div className="flex items-start gap-2.5">
                <Megaphone className={`mt-0.5 h-4 w-4 shrink-0 ${u.urgent ? "text-bad" : "text-brand"}`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-navy">
                    {u.urgent && <span className="chip mr-1.5 bg-bad text-white">Urgent</span>}
                    {u.title}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-[15px] text-ink">{u.body}</p>
                  <p className="mt-2 text-xs font-semibold text-slate">
                    <span className="text-navy">{formatAuthor(u.authorName, u.authorTitle) || "Ambassadors Football"}</span> · {dateTime12(u.createdAt)}
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      </>)}
    </div>
  );
}


/**
 * Two-way thread between a school's headmaster and its intramural coordinators.
 * Used on the headmaster's home and in the school page's Headmaster tab.
 */
export function MessageBoard({
  messages, postTo, refreshKey, mine, title, hint, canDelete,
}: {
  messages: HeadmasterMessage[];
  postTo: string;
  refreshKey: unknown[];
  mine: (m: HeadmasterMessage) => boolean;
  title: string;
  hint: string;
  canDelete?: boolean;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState({ title: "", body: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api(postTo, { method: "POST", body: f });
      setF({ title: "", body: "" });
      setMsg({ tone: "good", text: "Sent. They have been notified." });
      await qc.invalidateQueries({ queryKey: refreshKey });
    } catch (err) {
      setMsg({ tone: "bad", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    if (!confirm("Delete this message?")) return;
    await api(`/headmaster-messages/${id}`, { method: "DELETE" });
    await qc.invalidateQueries({ queryKey: refreshKey });
  };

  return (
    <>
      <SectionTitle>{title}</SectionTitle>
      <form onSubmit={send} className="sheet grid gap-2">
        <p className="text-sm text-slate">{hint}</p>
        <input className="field" placeholder="Subject (optional)" maxLength={120} value={f.title} onChange={(e) => setF((x) => ({ ...x, title: e.target.value }))} />
        <textarea className="field min-h-24" placeholder="Write your update…" maxLength={4000} required value={f.body} onChange={(e) => setF((x) => ({ ...x, body: e.target.value }))} />
        <button className="btn-primary justify-self-start" disabled={busy || !f.body.trim()}>
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send update
        </button>
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      </form>
      {messages.length > 0 && (
        <ul className="mt-3 grid gap-2">
          {messages.map((m) => {
            const own = mine(m);
            return (
              <li key={m.id} className={`sheet !py-3 ${own ? "border-l-4 border-l-brand" : "border-l-4 border-l-good"}`}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate">
                      <span className={own ? "text-brand" : "text-good"}>{m.fromHeadmaster ? "Headmaster" : "Coordinator"}</span>
                      {" · "}
                      <span className="text-navy">{formatAuthor(m.authorName, m.authorTitle) || "—"}</span> · {dateTime12(m.createdAt)}
                    </p>
                    {m.title && <p className="mt-1 font-bold text-navy">{m.title}</p>}
                    <p className="mt-1 whitespace-pre-line text-[15px] text-ink">{m.body}</p>
                  </div>
                  {(own || canDelete) && (
                    <button type="button" className="text-slate hover:text-bad" aria-label="Delete message" onClick={() => remove(m.id)}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
