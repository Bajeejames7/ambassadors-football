import { useEffect, useState, type CSSProperties } from "react";
import { Pencil } from "lucide-react";
import { EditIntramuralModal } from "../components/EditIntramural";
import { cssPhoto, photoForHubTab } from "../lib/photos";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, BookOpen, Megaphone, Send, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { cached, enqueue, useOffline } from "../lib/offline";
import { useIntramural, type Intramural, type TeamUpdate } from "../lib/queries";
import { dateTime12, formatAuthor, hasVirtueTeams, shortDate, VIRTUE_LABELS, WEEKDAYS } from "../lib/format";
import { Crest, Empty, ErrorNote, Modal, NameInput, Notice, PageTitle, PendingBadge, SectionTitle, Spinner, Tabs } from "../components/ui";
import { SessionsTab } from "./Staff";
import { PaymentsTab, PeopleTab, SetupTab } from "./Admin";
import { VirtueRadar } from "../components/VirtueRadar";
import { StatusChip } from "./Parent";
import { CoachPlayersTab, ReportsTab } from "./CoachPlayers";
import { ageGroupFor } from "../lib/format";
import { MessageBoard, type HeadmasterMessage } from "./Headmaster";
import { VirtuePointsBoard } from "../components/VirtuePoints";

const SECTION_LABEL: Record<string, string> = {
  summary: "Key numbers (players, sessions, attendance rate)",
  attendance: "Attendance by age group",
  sessions: "Recent session attendance",
  reports: "Coach post-session reports",
  virtues: "Virtue team standings",
  updates: "School updates & announcements",
};

/** Coordinators and Super Admins: message the headmaster; Super Admins also choose what the headmaster sees. */
function HeadmasterTab({ i }: { i: Intramural }) {
  const qc = useQueryClient();
  const key = ["headmaster-channel", i.id];
  const q = useQuery({
    queryKey: key,
    queryFn: () =>
      api<{ sections: string[]; allSections: string[]; canEditSections: boolean; headmasters: { id: number; name: string; positionTitle: string; status: string }[]; messages: HeadmasterMessage[] }>(
        `/intramurals/${i.id}/headmaster`,
      ),
  });
  const [saving, setSaving] = useState<string | null>(null);
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data!;

  const toggle = async (s: string) => {
    const next = d.sections.includes(s) ? d.sections.filter((x) => x !== s) : [...d.sections, s];
    setSaving(s);
    try {
      await api(`/intramurals/${i.id}/headmaster/sections`, { method: "PUT", body: { sections: next } });
      await qc.invalidateQueries({ queryKey: key });
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="grid gap-1">
      <div className="sheet text-sm">
        {d.headmasters.length === 0 ? (
          <p className="text-slate">
            No headmaster account for {i.name} yet.{d.canEditSections ? " Add one in Creator Control → Staff, role Headmaster." : " Ask a Super Admin to add one."} Messages you send now will be waiting for them.
          </p>
        ) : (
          <p className="text-slate">
            Headmaster: <span className="font-semibold text-navy">{d.headmasters.map((h) => formatAuthor(h.name, h.positionTitle)).join(", ")}</span>
          </p>
        )}
      </div>

      <MessageBoard
        messages={d.messages}
        postTo={`/intramurals/${i.id}/headmaster/messages`}
        refreshKey={key}
        mine={(m) => !m.fromHeadmaster}
        canDelete={d.canEditSections}
        title="Updates with the headmaster"
        hint="Send the headmaster an update. They get a notification, and anything they post shows here."
      />

      {d.canEditSections && (
        <>
          <SectionTitle>What the headmaster can see</SectionTitle>
          <div className="sheet grid gap-2">
            <p className="text-sm text-slate">Switch parts of {i.name}'s headmaster page on or off. Messages are always shown.</p>
            {d.allSections.map((s) => (
              <label key={s} className="flex items-center gap-3 text-[15px]">
                <input type="checkbox" className="h-5 w-5 accent-brand" checked={d.sections.includes(s)} disabled={saving !== null} onChange={() => toggle(s)} />
                <span className="text-ink">{SECTION_LABEL[s] ?? s}</span>
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

type Tab = "sessions" | "players" | "updates" | "reports" | "mentorship" | "tally" | "payments" | "people" | "setup" | "headmaster";

export function IntramuralHub() {
  const { id, tab } = useParams();
  const nav = useNavigate();
  const { me } = useAuth();
  const q = useIntramural(Number(id));
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const i = q.data!;
  const p = i.myPermissions;
  const virtueEnabled = hasVirtueTeams(i);
  const tabs: { id: Tab; label: string }[] = [
    { id: "sessions", label: i.programMode === "club" ? "Sessions & Camps" : "Sessions" },
    { id: "players", label: "Players" },
    { id: "updates", label: "Updates" },
    { id: "reports", label: "Reports" },
    { id: "mentorship", label: "Mentorship" },
    ...(virtueEnabled
      ? [{ id: "tally" as Tab, label: "4 Virtue Teams" }]
      : i.programMode === "club"
        ? [{ id: "tally" as Tab, label: "Events & Camps" }]
        : [{ id: "tally" as Tab, label: "Standings & Tally" }]),
    ...(p.includes("payments.manage") ? [{ id: "payments" as Tab, label: "Payments" }] : []),
    ...(p.includes("roles.assign") || p.includes("parents.approve") || p.includes("privileges.grant") ? [{ id: "people" as Tab, label: "People" }] : []),
    ...(p.includes("schedules.edit") || p.includes("airtable.manage") ? [{ id: "setup" as Tab, label: "Setup" }] : []),
    ...(me?.isSuperAdmin || me?.intramuralRoles?.[i.id] === "coordinator" ? [{ id: "headmaster" as Tab, label: "Headmaster" }] : []),
  ];
  const current = (tabs.find((t) => t.id === tab)?.id ?? "sessions") as Tab;
  return <HubBody i={i} tabs={tabs} current={current} onTab={(t) => nav(`/i/${i.id}/${t}`, { replace: true })} />;
}

function HubBody({ i, tabs, current, onTab }: { i: Intramural; tabs: { id: Tab; label: string }[]; current: Tab; onTab: (t: Tab) => void }) {
  const [editing, setEditing] = useState(false);
  const photo = cssPhoto(photoForHubTab(current, i.name));
  // The full-page photo follows the tab (and the school, on Sessions).
  useEffect(() => {
    document.documentElement.style.setProperty("--tab-photo", photo);
    return () => { document.documentElement.style.removeProperty("--tab-photo"); };
  }, [photo]);
  const canEdit = i.myPermissions.includes("schedules.edit");
  return (
    <>
      <div className="photo-navy relative mb-5 flex flex-wrap items-center gap-3 overflow-hidden rounded-[26px] px-4 pb-4 pt-8 text-white" style={{ "--photo": photo } as CSSProperties}>
        <svg className="pointer-events-none absolute -right-12 -top-8 h-44 w-44 opacity-[0.09]" viewBox="0 0 200 200" aria-hidden>
          <circle cx="100" cy="100" r="68" fill="none" stroke="white" strokeWidth="3" />
          <line x1="100" y1="0" x2="100" y2="200" stroke="white" strokeWidth="3" />
        </svg>
        <Crest i={i} size={52} />
        <div className="relative min-w-0 flex-1">
          <h1 className="display truncate text-[1.9rem] sm:text-[2.1rem]">{i.name}</h1>
          <p className="text-sm text-white/80">
            {hasVirtueTeams(i) ? "School · 4 Virtue Teams" : i.programMode === "school" ? "School Programme" : "Club · events & camps"} · {WEEKDAYS[i.sessionWeekday]}s · {i.countryName}
            {i.myIntramuralRole ? ` · ${i.myIntramuralRole === "coordinator" ? "Coordinator" : "Coach"}` : ""}
            {i.myAgeGroups && i.myAgeGroups.length > 0 ? ` · ${i.myAgeGroups.join(", ")}` : ""}
          </p>
        </div>
        {canEdit && (
          <button onClick={() => setEditing(true)} className="relative min-h-11 shrink-0 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/30 hover:bg-white/25">
            <Pencil className="mr-1 inline h-3.5 w-3.5" aria-hidden />Edit
          </button>
        )}
      </div>
      {editing && <EditIntramuralModal id={i.id} open onClose={() => setEditing(false)} />}
      <Tabs tabs={tabs} value={current} onChange={onTab} />
      {current === "sessions" && <SessionsTab i={i} />}
      {current === "players" && <PlayersTab i={i} />}
      {current === "updates" && <UpdatesTab i={i} />}
      {current === "reports" && <ReportsTab i={i} />}
      {current === "mentorship" && <MentorshipTab i={i} />}
      {current === "tally" && <TallyTab i={i} />}
      {current === "payments" && <PaymentsTab i={i} />}
      {current === "people" && <PeopleTab i={i} />}
      {current === "setup" && <SetupTab i={i} />}
      {current === "headmaster" && <HeadmasterTab i={i} />}
    </>
  );
}

/** Team updates & parent alerts with automatic Full Name · Position Title attribution. */
function UpdatesTab({ i }: { i: Intramural }) {
  const { me } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["updates", i.id], queryFn: () => cached<TeamUpdate[]>(`/intramurals/${i.id}/updates`) });
  const canPost = i.myPermissions.includes("can_post_updates");
  const [f, setF] = useState({ title: "", body: "", audience: "all" as "all" | "staff" | "parents", urgent: false });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  const post = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api(`/intramurals/${i.id}/updates`, { method: "POST", body: f });
      setF({ title: "", body: "", audience: "all", urgent: false });
      setMsg({ tone: "good", text: "Update posted and alerts sent." });
      void qc.invalidateQueries({ queryKey: ["updates", i.id] });
    } catch (err) {
      setMsg({ tone: "bad", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    if (!confirm("Delete this update?")) return;
    await api(`/updates/${id}`, { method: "DELETE" });
    void qc.invalidateQueries({ queryKey: ["updates", i.id] });
  };

  const AUDIENCE_LABEL: Record<string, string> = { all: "Everyone (Coaches & Parents)", staff: "Coaches & Staff", parents: "Parents" };

  return (
    <>
      {canPost && (
        <form onSubmit={post} className="sheet mb-4 grid gap-3">
          <div className="flex items-center gap-2">
            <Megaphone className="h-5 w-5 text-brand" aria-hidden />
            <h2 className="condensed text-lg text-navy">Post team update or parent alert</h2>
          </div>
          <p className="text-xs text-slate">
            Will show as sent by <strong className="text-navy">{formatAuthor(me?.name, me?.positionTitle || (me?.role === "super_admin" ? "Super Admin" : me?.role === "admin" ? "Admin" : i.myIntramuralRole === "coordinator" ? "Intramural Coordinator" : "Coach"))}</strong>
          </p>
          <div>
            <label className="label" htmlFor="up-title">Headline</label>
            <input id="up-title" className="field" required placeholder="e.g. Saturday kit & arrival reminder" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="up-body">Message</label>
            <textarea id="up-body" className="field" rows={3} required placeholder="Write the announcement for coaches or parents…" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="up-aud">Send to</label>
              <select id="up-aud" className="field" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value as "all" | "staff" | "parents" })}>
                <option value="all">Everyone (Coaches & Parents)</option>
                <option value="parents">Parents only</option>
                <option value="staff">Coaches & Staff only</option>
              </select>
            </div>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 self-end rounded-xl bg-page px-3 text-sm font-semibold text-navy">
              <input type="checkbox" className="h-4 w-4" checked={f.urgent} onChange={(e) => setF({ ...f, urgent: e.target.checked })} />
              Mark as urgent alert
            </label>
          </div>
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <button className="btn-primary justify-self-start" disabled={busy}><Send className="h-4 w-4" /> Post update</button>
        </form>
      )}
      {q.isLoading ? <Spinner /> : q.error ? <ErrorNote error={q.error} /> : (q.data ?? []).length === 0 ? (
        <Empty>No team updates or parent alerts posted yet.</Empty>
      ) : (
        <ul className="grid gap-3">
          {q.data!.map((u) => (
            <li key={u.id} className={`sheet ${u.urgent ? "ring-2 ring-bad/50" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {u.urgent && <span className="chip bg-bad text-white">Urgent</span>}
                    <span className="chip bg-page text-slate">{AUDIENCE_LABEL[u.audience] ?? u.audience}</span>
                  </div>
                  <p className="mt-1.5 text-[16px] font-bold text-navy">{u.title}</p>
                </div>
                {(me?.isSuperAdmin || u.authorId === me?.id) && (
                  <button className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-slate hover:bg-page hover:text-bad" aria-label="Delete update" onClick={() => remove(u.id)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <p className="mt-1 whitespace-pre-line text-[15px] text-ink">{u.body}</p>
              <p className="mt-2.5 text-xs font-semibold text-slate">
                <span className="text-navy">{formatAuthor(u.authorName, u.authorTitle) || "Ambassadors Team"}</span> · {dateTime12(u.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

interface TeamRequest {
  id: number;
  firstName: string;
  lastName: string;
  category: string;
  team: string;
  requestedTeam: string;
  requestedAt: string;
}

function VirtueTeamRequests({ i }: { i: Intramural }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["team-requests", i.id],
    queryFn: () => api<TeamRequest[]>(`/intramurals/${i.id}/team-requests`),
  });
  const [busyId, setBusyId] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  const list = q.data ?? [];
  const teamById = (tid: string) => i.teams.find((t) => t.id === tid);

  const decide = async (req: TeamRequest, body: { team?: string; decline?: boolean }) => {
    setBusyId(req.id);
    setMsg(null);
    try {
      const res = await api<{ ok: boolean; team: string }>(`/players/${req.id}/team-request/decide`, {
        method: "POST",
        body,
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["team-requests", i.id] }),
        qc.invalidateQueries({ queryKey: ["players", i.id] }),
      ]);
      if (body.decline) {
        setMsg({ tone: "good", text: `Declined ${req.firstName}'s team choice.` });
      } else {
        const finalId = res.team || body.team || req.requestedTeam;
        const finalName = teamById(finalId)?.name ?? finalId;
        setMsg({ tone: "good", text: `Connected ${req.firstName} to ${finalName}.` });
      }
    } catch (err) {
      setMsg({ tone: "bad", text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  if (list.length === 0) {
    return msg ? <div className="mb-3"><Notice tone={msg.tone}>{msg.text}</Notice></div> : null;
  }

  return (
    <div className="sheet mb-4 grid gap-3">
      <h2 className="condensed text-lg text-navy">Virtue team choices from parents</h2>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <ul className="divide-y divide-line">
        {list.map((req) => {
          const chosen = teamById(req.requestedTeam);
          const chosenName = chosen?.name ?? req.requestedTeam;
          const current = req.team ? teamById(req.team) : undefined;
          const currentName = current?.name ?? req.team;
          const disabled = busyId === req.id;
          return (
            <li key={req.id} className="grid gap-2 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="text-[15px]">
                  <Link to={`/players/${req.id}`} className="font-bold text-navy hover:underline">
                    {req.firstName} {req.lastName}
                  </Link>
                  {req.category && <span className="text-sm text-slate"> · {req.category}</span>}
                </p>
                <p className="flex flex-wrap items-center gap-1.5 text-sm">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-navy">
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: chosen?.color ?? "#64748b" }}
                      aria-hidden
                    />
                    {chosenName}
                  </span>
                  {req.team && <span className="text-slate">(currently {currentName})</span>}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={disabled}
                  onClick={() => void decide(req, {})}
                >
                  Connect to {chosenName}
                </button>
                <select
                  className="field w-auto text-sm"
                  aria-label={`Or choose another team for ${req.firstName} ${req.lastName}`}
                  value=""
                  disabled={disabled}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v) void decide(req, { team: v });
                  }}
                >
                  <option value="">Or choose another team</option>
                  {i.teams.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={disabled}
                  onClick={() => {
                    if (!confirm(`Decline ${req.firstName} ${req.lastName}'s choice of ${chosenName}?`)) return;
                    void decide(req, { decline: true });
                  }}
                >
                  Decline
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PlayersTab({ i }: { i: Intramural }) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const canRegister = i.myPermissions.includes("players.register");
  return (
    <>
      {hasVirtueTeams(i) && canRegister && <VirtueTeamRequests i={i} />}
      <CoachPlayersTab i={i} onAddPlayer={canRegister ? () => setAdding(true) : undefined} />
      {adding && <AddPlayer i={i} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void qc.invalidateQueries({ queryKey: ["players", i.id] }); }} />}
    </>
  );
}

function AddPlayer({ i, onClose, onSaved }: { i: Intramural; onClose: () => void; onSaved: () => void }) {
  const { me } = useAuth();
  const parents = useQuery({ queryKey: ["creator-parents"], queryFn: () => api<any[]>("/creator/parents"), enabled: !!me?.isSuperAdmin });
  const [f, setF] = useState({ firstName: "", lastName: "", dateOfBirth: "", birthYear: "", category: "", team: "", parentId: "", guardianName: "", guardianEmail: "", guardianPhone: "", medicalNotes: "" });
  const thisYear = new Date().getFullYear();
  const [error, setError] = useState("");
  const pickParent = (pid: string) => {
    const found = (parents.data ?? []).find((p) => String(p.id) === pid);
    setF((prev) => ({
      ...prev,
      parentId: pid,
      guardianName: found ? found.name : prev.guardianName,
      guardianEmail: found ? found.email : prev.guardianEmail,
      guardianPhone: found ? (found.phone ?? "") : prev.guardianPhone,
    }));
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api(`/intramurals/${i.id}/players`, {
        method: "POST",
        body: {
          ...f,
          dateOfBirth: f.dateOfBirth || null,
          birthYear: f.birthYear ? Number(f.birthYear) : null,
          parentId: f.parentId ? Number(f.parentId) : null,
        },
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <Modal open onClose={onClose} title="Register a player">
      <form onSubmit={save} className="grid gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="pf">First name</label><NameInput id="pf" value={f.firstName} onChange={(v) => setF({ ...f, firstName: v })} required autoComplete="off" /></div>
          <div><label className="label" htmlFor="pl">Last name</label><NameInput id="pl" value={f.lastName} onChange={(v) => setF({ ...f, lastName: v })} autoComplete="off" /></div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="py">Birth year</label>
            <select id="py" className="field" value={f.birthYear} onChange={(e) => setF({ ...f, birthYear: e.target.value, category: e.target.value ? ageGroupFor(Number(e.target.value)) : f.category })}>
              <option value="">Choose</option>
              {Array.from({ length: 16 }, (_, k) => thisYear - 3 - k).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <div><label className="label" htmlFor="pc">Age group</label><select id="pc" className="field" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">From birth year</option>{i.categories.map((c) => <option key={c}>{c}</option>)}</select></div>
        </div>
        {hasVirtueTeams(i) && i.teams.length > 0 && <div><label className="label" htmlFor="pt">Virtue team (every Rafiki child has one)</label><select id="pt" className="field" required value={f.team} onChange={(e) => setF({ ...f, team: e.target.value })}><option value="">Choose a team</option>{i.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>}
        {me?.isSuperAdmin && (parents.data ?? []).length > 0 && (
          <div>
            <label className="label" htmlFor="pparent">Link registered parent account (optional)</label>
            <select id="pparent" className="field" value={f.parentId} onChange={(e) => pickParent(e.target.value)}>
              <option value="">None / enter guardian details below</option>
              {(parents.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.phone || p.email})</option>
              ))}
            </select>
          </div>
        )}
        <div><label className="label" htmlFor="pg">Parent or guardian</label><NameInput id="pg" value={f.guardianName} onChange={(v) => setF({ ...f, guardianName: v })} autoComplete="off" /></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="pp">Parent phone</label><input id="pp" className="field" type="tel" value={f.guardianPhone} onChange={(e) => setF({ ...f, guardianPhone: e.target.value })} /></div>
          <div><label className="label" htmlFor="pe">Parent email</label><input id="pe" className="field" type="email" value={f.guardianEmail} onChange={(e) => setF({ ...f, guardianEmail: e.target.value })} /></div>
        </div>
        <div><label className="label" htmlFor="pd">Date of birth (optional)</label><input id="pd" type="date" className="field" value={f.dateOfBirth} onChange={(e) => setF({ ...f, dateOfBirth: e.target.value, birthYear: e.target.value ? e.target.value.slice(0, 4) : f.birthYear, category: e.target.value ? ageGroupFor(Number(e.target.value.slice(0, 4))) : f.category })} /></div>
        <div><label className="label" htmlFor="pm">Allergies or medical notes</label><textarea id="pm" className="field" rows={2} value={f.medicalNotes} onChange={(e) => setF({ ...f, medicalNotes: e.target.value })} /></div>
        {error && <Notice tone="bad">{error}</Notice>}
        <button className="btn-primary">Register player</button>
      </form>
    </Modal>
  );
}

/** One player, as coaches see them: progress plus quick feedback, virtue scores and awards. */
export function PlayerPage() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["progress", id], queryFn: () => cached<any>(`/players/${id}/progress`) });
  const intramural = useIntramural(q.data?.player.intramuralId ?? 0);
  const [msg, setMsg] = useState("");
  const [fb, setFb] = useState({ category: "Teamwork", rating: 4, note: "", visibleToParent: true });
  const [scores, setScores] = useState<Record<string, number>>({});
  const [award, setAward] = useState({ award: "", virtue: "", reason: "" });
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamErr, setTeamErr] = useState("");
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorNote error={q.error} />;
  const p = q.data;
  const pl = p.player;
  const refresh = () => void qc.invalidateQueries({ queryKey: ["progress", id] });
  const sendFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    await api(`/players/${id}/feedback`, { method: "POST", body: fb });
    setFb({ ...fb, note: "" });
    setMsg("Feedback saved.");
    refresh();
  };
  const sendScores = async () => {
    await api(`/players/${id}/virtues`, { method: "POST", body: { scores } });
    setScores({});
    setMsg("Virtue scores saved.");
    refresh();
  };
  const sendAward = async (e: React.FormEvent) => {
    e.preventDefault();
    await api(`/intramurals/${pl.intramuralId}/awards`, { method: "POST", body: { playerId: id, ...award } });
    setAward({ award: "", virtue: "", reason: "" });
    setMsg("Award given. The parents are told.");
    refresh();
  };
  const school = intramural.data;
  const virtueEnabled = hasVirtueTeams(
    school ?? { slug: pl.intramuralSlug ?? pl.slug, hasVirtueTeams: pl.hasVirtueTeams },
  );
  const canAssignTeam = virtueEnabled && !!school && school.teams.length > 0 && school.myPermissions.includes("players.register");
  const currentTeam: string = pl.team || "";
  const requestedTeam: string = pl.requestedTeam || "";
  const teamById = (tid: string) => school?.teams.find((t) => t.id === tid);
  const requestedTeamObj = requestedTeam ? teamById(requestedTeam) : undefined;
  const requestedTeamName = requestedTeamObj?.name ?? requestedTeam;
  const assignTeam = async (team?: string) => {
    setTeamBusy(true);
    setTeamErr("");
    try {
      const res = await api<{ ok: boolean; team: string }>(`/players/${id}/team-request/decide`, {
        method: "POST",
        body: team ? { team } : {},
      });
      const finalId = res.team || team || requestedTeam;
      const finalName = teamById(finalId)?.name ?? finalId;
      setMsg(finalName ? `Connected to ${finalName}.` : "Virtue team updated.");
      await Promise.all([
        q.refetch(),
        qc.invalidateQueries({ queryKey: ["team-requests", pl.intramuralId] }),
        qc.invalidateQueries({ queryKey: ["players", pl.intramuralId] }),
      ]);
    } catch (err) {
      setTeamErr((err as Error).message);
    } finally {
      setTeamBusy(false);
    }
  };
  return (
    <>
      <PageTitle banner title={`${pl.firstName} ${pl.lastName}`} sub={[pl.intramuralName, pl.category, virtueEnabled ? pl.team : ""].filter(Boolean).join(" · ")} />
      {msg && <Notice tone="good">{msg}</Notice>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sheet">
          <p className="text-sm font-semibold text-slate">Attendance this season</p>
          <p className="display mt-1 text-[2.6rem] text-navy">{p.attendance.rate == null ? "—" : `${p.attendance.rate}%`}</p>
          <p className="text-sm text-slate">{p.attendance.attended} of {p.attendance.recorded}</p>
        </div>
        <div className="sheet text-[15px]">
          <p className="text-sm font-semibold text-slate">Parent or guardian</p>
          <p className="mt-1 font-bold">{pl.guardianName || "—"}</p>
          {pl.guardianPhone && <a className="block text-brand" href={`tel:${pl.guardianPhone}`}>{pl.guardianPhone}</a>}
          {pl.guardianEmail && <a className="block text-brand" href={`mailto:${pl.guardianEmail}`}>{pl.guardianEmail}</a>}
          {pl.medicalNotes && <p className="mt-2 rounded-lg bg-bad/10 p-2 text-sm text-bad">Medical: {pl.medicalNotes}</p>}
        </div>
      </div>

      {canAssignTeam && school && (
        <>
          <SectionTitle>Virtue team</SectionTitle>
          <div className="sheet grid gap-3">
            <div>
              <label className="label" htmlFor="pl-virtue-team">Virtue team</label>
              <select
                id="pl-virtue-team"
                className="field"
                value={currentTeam}
                disabled={teamBusy}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v && v !== currentTeam) void assignTeam(v);
                }}
              >
                <option value="" disabled={!!currentTeam}>No team</option>
                {school.teams.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            {requestedTeam && requestedTeam !== currentTeam && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-page px-3 py-2 text-sm">
                <span className="flex items-center gap-1.5 text-ink">
                  Parent chose:
                  <span className="inline-flex items-center gap-1.5 font-semibold text-navy">
                    {requestedTeamObj && (
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: requestedTeamObj.color }}
                        aria-hidden
                      />
                    )}
                    {requestedTeamName}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={teamBusy}
                  onClick={() => void assignTeam()}
                >
                  Connect
                </button>
              </div>
            )}
            {teamErr && <Notice tone="bad">{teamErr}</Notice>}
          </div>
        </>
      )}

      <SectionTitle>Virtues</SectionTitle>
      <div className="sheet">
        <VirtueRadar data={p.virtues} />
        <p className="label mt-2">Score today (1–10)</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {Object.entries(VIRTUE_LABELS).map(([k, label]) => (
            <label key={k} className="flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 py-1.5 ring-1 ring-line">
              <span className="text-sm font-semibold">{label}</span>
              <select className="min-h-11 rounded-md bg-page px-2 py-1 text-[16px]" value={scores[k] ?? ""} onChange={(e) => setScores({ ...scores, [k]: Number(e.target.value) })}>
                <option value="">–</option>
                {Array.from({ length: 10 }, (_, n) => <option key={n + 1}>{n + 1}</option>)}
              </select>
            </label>
          ))}
        </div>
        <button className="btn-primary mt-3" disabled={!Object.keys(scores).length} onClick={sendScores}>Save scores</button>
      </div>

      <SectionTitle>Feedback for the parents</SectionTitle>
      <form onSubmit={sendFeedback} className="sheet grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="fc">Category</label>
            <select id="fc" className="field" value={fb.category} onChange={(e) => setFb({ ...fb, category: e.target.value })}>
              {["Technical", "Teamwork", "Attitude", "Fitness", "Leadership", "Faith & character"].map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="fr">Rating</label>
            <select id="fr" className="field" value={fb.rating} onChange={(e) => setFb({ ...fb, rating: Number(e.target.value) })}>
              {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} of 5</option>)}
            </select>
          </div>
        </div>
        <textarea className="field" rows={2} aria-label="Note" placeholder="What did you see today?" value={fb.note} onChange={(e) => setFb({ ...fb, note: e.target.value })} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fb.visibleToParent} onChange={(e) => setFb({ ...fb, visibleToParent: e.target.checked })} /> Parents can see this</label>
        <button className="btn-primary justify-self-start">Save feedback</button>
      </form>

      <SectionTitle>Weekly character award</SectionTitle>
      <form onSubmit={sendAward} className="sheet grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="aw">Award</label><input id="aw" className="field" placeholder={virtueEnabled ? "e.g. Fortitude Award" : "e.g. Most Improved Player"} value={award.award} onChange={(e) => setAward({ ...award, award: e.target.value })} required /></div>
          <div><label className="label" htmlFor="av">Virtue</label><select id="av" className="field" value={award.virtue} onChange={(e) => setAward({ ...award, virtue: e.target.value })}><option value="">—</option>{Object.entries(VIRTUE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        </div>
        <input className="field" aria-label="Reason" placeholder="Why? Parents will read this." value={award.reason} onChange={(e) => setAward({ ...award, reason: e.target.value })} />
        <button className="btn-blue justify-self-start"><Award className="h-4 w-4" /> Give award</button>
      </form>

      <SectionTitle>History</SectionTitle>
      <ul className="sheet divide-y divide-line py-1">
        {p.attendance.history.slice(0, 8).map((h: any) => (
          <li key={h.sessionId} className="flex items-center justify-between py-2"><span>{shortDate(h.date)}</span><StatusChip status={h.status} at={h.checkedInAt} /></li>
        ))}
        {p.attendance.history.length === 0 && <li className="py-3 text-slate">No sessions recorded yet.</li>}
      </ul>
      {p.injuries.length > 0 && (
        <>
          <SectionTitle>Injuries</SectionTitle>
          <ul className="grid gap-2">
            {p.injuries.map((j: any) => (
              <li key={j.id} className="sheet text-[15px]"><span className="font-bold">{j.severity}</span> · {j.bodyPart} — {j.description} <span className="text-sm text-slate">({dateTime12(j.createdAt)}{j.acknowledgedAt ? ", parent has seen it" : ""})</span></li>
            ))}
          </ul>
        </>
      )}
      {intramural.data && <p className="mt-6"><Link className="text-sm font-semibold text-brand" to={`/i/${pl.intramuralId}/players`}>Back to {intramural.data.name}</Link></p>}
    </>
  );
}

function MentorshipTab({ i }: { i: Intramural }) {
  const { pending } = useOffline();
  const q = useQuery({ queryKey: ["mentorship", i.id], queryFn: () => cached<any[]>(`/intramurals/${i.id}/mentorship`) });
  const players = useQuery({ queryKey: ["players", i.id], queryFn: () => cached<any[]>(`/intramurals/${i.id}/players`) });
  const sessions = useQuery({ queryKey: ["sessions", i.id], queryFn: () => cached<any[]>(`/intramurals/${i.id}/sessions`) });
  const today = new Date().toISOString().slice(0, 10);
  const recent = (sessions.data ?? []).filter((s) => s.date <= today).reverse();
  const [f, setF] = useState({ sessionId: 0, playerId: 0, discussionNotes: "", scripture: "", scriptureMilestone: "", prayerPoints: "", welfareObservation: "" });
  const [msg, setMsg] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    await enqueue("mentorship", { ...f, intramuralId: i.id, sessionId: f.sessionId || recent[0]?.id || null, playerId: f.playerId || null }, "Mentorship reflection");
    setMsg("Reflection saved.");
    setF({ ...f, discussionNotes: "", scripture: "", scriptureMilestone: "", prayerPoints: "", welfareObservation: "", playerId: 0 });
  };
  const queued = pending.filter((o) => o.type === "mentorship" && o.payload.intramuralId === i.id);
  return (
    <>
      <p className="mb-3 flex items-start gap-2 rounded-xl bg-white p-3 text-sm text-slate ring-1 ring-line">
        <BookOpen className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> Reflection logs are for coaches and coordinators. Parents never see them.
      </p>
      <form onSubmit={save} className="sheet grid gap-3">
        <h2 className="condensed text-lg text-navy">Post-practice reflection</h2>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="ms">Session</label>
            <select id="ms" className="field" value={f.sessionId} onChange={(e) => setF({ ...f, sessionId: Number(e.target.value) })}>
              <option value={0}>{recent[0] ? `Latest (${shortDate(recent[0].date)})` : "None"}</option>
              {recent.slice(1, 10).map((s) => <option key={s.id} value={s.id}>{shortDate(s.date)}</option>)}
            </select>
          </div>
          <div><label className="label" htmlFor="mp">About</label>
            <select id="mp" className="field" value={f.playerId} onChange={(e) => setF({ ...f, playerId: Number(e.target.value) })}>
              <option value={0}>The whole group</option>
              {(players.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.firstName} {p.lastName}</option>)}
            </select>
          </div>
        </div>
        <div><label className="label" htmlFor="md">Discussion notes</label><textarea id="md" className="field" rows={3} value={f.discussionNotes} onChange={(e) => setF({ ...f, discussionNotes: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="msc">Scripture</label><input id="msc" className="field" placeholder="e.g. Joshua 1:9" value={f.scripture} onChange={(e) => setF({ ...f, scripture: e.target.value })} /></div>
          <div><label className="label" htmlFor="mm">Milestone</label><input id="mm" className="field" placeholder="e.g. Memorised verse" value={f.scriptureMilestone} onChange={(e) => setF({ ...f, scriptureMilestone: e.target.value })} /></div>
        </div>
        <div><label className="label" htmlFor="mpp">Prayer points</label><textarea id="mpp" className="field" rows={2} value={f.prayerPoints} onChange={(e) => setF({ ...f, prayerPoints: e.target.value })} /></div>
        <div><label className="label" htmlFor="mw">Welfare observation</label><textarea id="mw" className="field" rows={2} value={f.welfareObservation} onChange={(e) => setF({ ...f, welfareObservation: e.target.value })} /></div>
        {msg && <Notice tone="good">{msg}</Notice>}
        <button className="btn-primary justify-self-start">Save reflection</button>
      </form>
      <SectionTitle>Recent reflections</SectionTitle>
      {queued.map((o) => <div key={o.id} className="sheet mb-2 flex items-center justify-between"><span className="text-[15px]">{o.payload.discussionNotes || o.payload.prayerPoints || "Reflection"}</span><PendingBadge /></div>)}
      {q.isLoading ? <Spinner /> : (q.data ?? []).length === 0 && !queued.length ? <Empty>No reflections yet.</Empty> : (
        <ul className="grid gap-2">
          {(q.data ?? []).map((m) => (
            <li key={m.id} className="sheet text-[15px]">
              <p className="text-sm text-slate">{m.coach} · {m.sessionDate ? shortDate(m.sessionDate) : dateTime12(m.createdAt)}{m.playerName ? ` · about ${m.playerName}` : ""}</p>
              {m.discussionNotes && <p className="mt-1">{m.discussionNotes}</p>}
              {m.scripture && <p className="mt-1"><span className="font-semibold">Scripture:</span> {m.scripture}{m.scriptureMilestone ? ` (${m.scriptureMilestone})` : ""}</p>}
              {m.prayerPoints && <p className="mt-1"><span className="font-semibold">Prayer:</span> {m.prayerPoints}</p>}
              {m.welfareObservation && <p className="mt-1"><span className="font-semibold">Welfare:</span> {m.welfareObservation}</p>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function TallyTab({ i }: { i: Intramural }) {
  const q = useQuery({ queryKey: ["tally", i.id], queryFn: () => cached<any>(`/intramurals/${i.id}/tally`) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorNote error={q.error} />;
  const t = q.data;
  const virtueEnabled = hasVirtueTeams(i);
  return (
    <>
      {virtueEnabled && t.teams.length > 0 && (
        <>
          <h2 className="condensed mb-1 text-lg text-navy">Virtue team points</h2>
          <p className="mb-3 text-sm text-slate">Tap a button to give points to a team. Use −50 only to fix a mistake.</p>
          <VirtuePointsBoard intramuralId={i.id} teams={t.teams} log={t.virtueLog} canAward={i.myPermissions.includes("tally.write")} />
        </>
      )}
      <SectionTitle>Match results</SectionTitle>
      {t.matches.length === 0 ? <Empty>Scores entered in Field check-in appear here.</Empty> : (
        <ul className="sheet divide-y divide-line py-1">
          {t.matches.map((m: any) => (
            <li key={m.id} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 py-2.5 text-[15px]">
              <span className="truncate text-right font-semibold">{m.team}</span>
              <span className="display rounded-lg bg-navy px-2.5 py-1 text-lg text-white">{m.points}–{m.opponentPoints}</span>
              <span className="truncate font-semibold">{m.opponent}</span>
            </li>
          ))}
        </ul>
      )}
      {virtueEnabled && t.sportsmanship.length > 0 && (
        <>
          <SectionTitle>Sportsmanship points</SectionTitle>
          <ul className="sheet divide-y divide-line py-1">
            {t.sportsmanship.map((s: any) => <li key={s.team} className="flex justify-between py-2"><span>{i.teams.find((x) => x.id === s.team)?.name ?? s.team}</span><span className="font-bold">{s.points}</span></li>)}
          </ul>
        </>
      )}
      <SectionTitle>Character awards</SectionTitle>
      {t.awards.length === 0 ? <Empty>Give awards from a player's page.</Empty> : (
        <ul className="grid gap-2">
          {t.awards.map((a: any) => (
            <li key={a.id} className="sheet flex items-start gap-3">
              <Award className="h-5 w-5 shrink-0 text-warn" aria-hidden />
              <div><p className="font-bold">{a.playerName} — {a.award}</p><p className="text-sm text-slate">Week of {shortDate(a.weekOf)}{a.reason ? ` · ${a.reason}` : ""}</p></div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
