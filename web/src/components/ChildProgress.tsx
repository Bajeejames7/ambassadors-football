import { useState } from "react";
import { Award, CalendarCheck2, ClipboardList, ExternalLink, Megaphone, MessageSquareQuote, Shield, Sparkles, Smartphone, UserRound } from "lucide-react";
import { dateTime12, formatAuthor, hasVirtueTeams, money, shortDate, time12, VIRTUE_LABELS, WEEKDAYS } from "../lib/format";
import { MpesaModal } from "./MpesaModal";
import { AirtableForm } from "./AirtableForm";

/** Shape of GET /players/:id/overview. */
export interface Overview {
  player: {
    id: number; firstName: string; lastName: string; ageGroup: string; intramuralName: string; slug?: string; hasVirtueTeams?: boolean; programMode: "school" | "club";
    team: { id: string; name: string; color: string } | null; termStart: string | null; termEnd: string | null;
  };
  coaches: string[];
  coachDetails?: { name: string; positionTitle: string }[];
  attendance: {
    attended: number; missed: number; excused: number; total: number;
    sessions: { sessionId: number; date: string; kind: string; title: string; status: string; injured: boolean }[];
  };
  timeline: { type: "feedback" | "award" | "virtue"; at: string; sessionDate: string | null; title: string; body: string; rating: number | null; coach: string | null; coachTitle?: string | null }[];
  camps: { id: number; date: string; endDate: string | null; kind: string; title: string }[];
  payment: {
    currency: string; mpesaEnabled: boolean; termLabel: string; termFee: number | null; deadline: string | null;
    method: "paybill" | "till"; paybill: string; till: string; accountReference: string; instructions: string;
    charged: number; paid: number; balance: number; status: "none" | "paid" | "pending" | "partial" | "unpaid";
  };
  airtableFormUrl?: string;
  requirements?: {
    kit?: string;
    gearRules?: string;
    arrivalTime?: string;
    fieldRules?: string;
    notes?: string;
    location?: string;
    dressCode?: string;
    categories?: string[];
    sessionWeekday?: number;
    sessionStart?: string;
    sessionEnd?: string;
  };
  updates?: {
    id: number;
    authorName: string;
    authorTitle: string;
    title: string;
    body: string;
    urgent: boolean;
    createdAt: string;
  }[];
}

/** Program, Virtue Team (Rafiki only) or camp, age group and coach. */
export function Placement({ o }: { o: Overview }) {
  const school = o.player.programMode === "school";
  const virtueSchool = hasVirtueTeams(o.player);
  const nextCamp = o.camps[0];
  const coachList = o.coachDetails?.length
    ? o.coachDetails.slice(0, 3).map((c) => formatAuthor(c.name, c.positionTitle)).join(", ")
    : o.coaches.length
      ? o.coaches.slice(0, 3).join(", ")
      : "Being assigned";
  return (
    <section aria-label="Program and team" className="sheet grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
      <Fact icon={Shield} label="Program">
        {virtueSchool
          ? `${o.player.intramuralName} · 4 Virtue Teams`
          : school
            ? `${o.player.intramuralName} · School Programme`
            : `${o.player.intramuralName} · Club, camps & events`}
      </Fact>
      {virtueSchool ? (
        <Fact icon={Sparkles} label="Virtue Team">
          {o.player.team ? (
            <span className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-full ring-2 ring-white" style={{ background: o.player.team.color }} aria-hidden />
              {o.player.team.name}
            </span>
          ) : "Not placed yet"}
        </Fact>
      ) : !school ? (
        <Fact icon={Sparkles} label="Next camp or event">
          {nextCamp ? `${nextCamp.title || nextCamp.kind}, ${shortDate(nextCamp.date)}` : "None booked yet"}
        </Fact>
      ) : (
        <Fact icon={Sparkles} label="Current term">
          {o.player.termStart && o.player.termEnd
            ? `${shortDate(o.player.termStart)} – ${shortDate(o.player.termEnd)}`
            : nextCamp
              ? `${nextCamp.title || nextCamp.kind}, ${shortDate(nextCamp.date)}`
              : "Active school term"}
        </Fact>
      )}
      <Fact icon={CalendarCheck2} label="Age group">{o.player.ageGroup || "Not set"}</Fact>
      <Fact icon={UserRound} label={o.coaches.length > 1 ? "Coaches" : "Coach"}>{coachList}</Fact>
    </section>
  );
}

/** Intramural-specific requirements set by Admins (kit, gear rules, arrival time, field rules). */
export function RequirementsCard({ o }: { o: Overview }) {
  const r = o.requirements;
  if (!r) return null;
  const rows = [
    r.kit || r.dressCode ? ["Required kit & uniform", r.kit || r.dressCode] : null,
    r.gearRules ? ["Shin guards & water bottle", r.gearRules] : null,
    r.arrivalTime ? ["Arrival & dismissal", r.arrivalTime] : null,
    r.fieldRules ? ["Field rules", r.fieldRules] : null,
    r.sessionWeekday !== undefined && r.sessionStart && r.sessionEnd
      ? ["Regular session", `${WEEKDAYS[r.sessionWeekday]}s, ${time12(r.sessionStart)} – ${time12(r.sessionEnd)}${r.location ? ` · ${r.location}` : ""}`]
      : null,
    r.categories?.length ? ["Age groups", r.categories.join(", ")] : null,
  ].filter(Boolean) as [string, string][];
  if (rows.length === 0 && !r.notes) return null;
  return (
    <section aria-label="Intramural requirements" className="sheet grid gap-2.5 text-[15px]">
      <p className="flex items-center gap-2 text-sm font-bold text-navy"><ClipboardList className="h-4 w-4 text-brand" aria-hidden /> {o.player.intramuralName} requirements</p>
      <dl className="grid gap-2">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs font-semibold text-slate">{k}</dt>
            <dd className="text-[15px] text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      {r.notes && <p className="rounded-xl bg-page p-3 text-sm text-slate">{r.notes}</p>}
    </section>
  );
}

/** Recent announcements & updates for parents with Full Name · Position Title. */
export function UpdatesCard({ o }: { o: Overview }) {
  const list = o.updates ?? [];
  if (list.length === 0) return null;
  return (
    <ul className="grid gap-2.5">
      {list.map((u) => (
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
                <span className="text-navy">{formatAuthor(u.authorName, u.authorTitle) || "Ambassadors Team"}</span> · {dateTime12(u.createdAt)}
              </p>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Fact({ icon: Icon, label, children }: { icon: typeof Shield; label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-slate"><Icon className="h-3.5 w-3.5" aria-hidden /> {label}</p>
      <p className="mt-0.5 text-[15px] font-bold leading-snug text-navy">{children}</p>
    </div>
  );
}

const STATUS = {
  attended: { label: "Attended", color: "var(--color-good)" },
  excused: { label: "Excused or injured", color: "var(--color-warn)" },
  missed: { label: "Missed", color: "var(--color-bad)" },
};

/** Attended vs missed vs excused, as one bar, then the dates. */
export function AttendanceCard({ o }: { o: Overview }) {
  const [all, setAll] = useState(false);
  const a = o.attendance;
  const rate = a.total ? Math.round((100 * a.attended) / a.total) : null;
  const list = all ? a.sessions : a.sessions.slice(0, 8);
  return (
    <section aria-label="Session attendance" className="sheet">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate">Session attendance</p>
          <p className="extrude display mt-1 text-[2.6rem] text-navy">{rate == null ? "None yet" : `${rate}%`}</p>
        </div>
        <p className="pb-2 text-right text-sm text-slate">{a.attended} of {a.total} sessions</p>
      </div>
      {a.total > 0 && (
        <>
          <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-page" role="img"
            aria-label={`Attended ${a.attended}, excused or injured ${a.excused}, missed ${a.missed}`}>
            {(["attended", "excused", "missed"] as const).map((k) =>
              a[k] > 0 ? <span key={k} style={{ width: `${(100 * a[k]) / a.total}%`, background: STATUS[k].color }} className="h-full first:rounded-l-full last:rounded-r-full [&+&]:ml-0.5" /> : null,
            )}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {(["attended", "excused", "missed"] as const).map((k) => (
              <li key={k} className="flex items-center gap-1.5 text-ink">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS[k].color }} aria-hidden />
                {STATUS[k].label} <strong>{a[k]}</strong>
              </li>
            ))}
          </ul>
          <ul className="mt-4 divide-y divide-line border-t border-line">
            {list.map((s) => {
              const k = s.status === "present" || s.status === "late" ? "attended" : s.status === "excused" || s.injured ? "excused" : "missed";
              return (
                <li key={s.sessionId} className="flex items-center justify-between gap-3 py-2 text-[15px]">
                  <span>{shortDate(s.date)}{s.kind !== "training" ? ` · ${s.title || s.kind}` : ""}</span>
                  <span className="chip" style={{ color: STATUS[k].color, background: `color-mix(in srgb, ${STATUS[k].color} 12%, white)` }}>
                    {s.status === "late" ? "Late" : s.injured && k === "excused" ? "Injured" : STATUS[k].label.split(" ")[0]}
                  </span>
                </li>
              );
            })}
          </ul>
          {a.sessions.length > 8 && (
            <button className="mt-2 min-h-11 px-1 text-sm font-semibold text-brand" onClick={() => setAll(!all)}>
              {all ? "Show fewer" : `Show all ${a.sessions.length} dates`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** Coach notes, skill ratings and virtue milestones, newest first. */
export function CoachTimeline({ o }: { o: Overview }) {
  if (o.timeline.length === 0) {
    return <p className="sheet py-6 text-center text-[15px] text-slate">No coach notes yet. Coaches add them after sessions.</p>;
  }
  return (
    <ol className="sheet relative grid gap-4 pl-9">
      <span className="absolute bottom-5 left-[1.35rem] top-5 w-px bg-line" aria-hidden />
      {o.timeline.map((t, n) => {
        const Icon = t.type === "award" ? Award : t.type === "virtue" ? Sparkles : MessageSquareQuote;
        return (
          <li key={n} className="relative">
            <span className={`absolute -left-[1.85rem] top-0.5 grid h-6 w-6 place-items-center rounded-full ring-4 ring-white ${t.type === "feedback" ? "bg-brand" : "bg-warn"}`}>
              <Icon className="h-3.5 w-3.5 text-white" aria-hidden />
            </span>
            <p className="text-xs font-semibold text-slate">
              {shortDate(t.sessionDate ?? t.at.slice(0, 10))}
              {formatAuthor(t.coach, t.coachTitle) ? ` · ${formatAuthor(t.coach, t.coachTitle)}` : ""}
            </p>
            <p className="font-bold text-navy">
              {t.type === "virtue"
                ? `Virtue milestone: ${VIRTUE_LABELS[t.title as keyof typeof VIRTUE_LABELS] ?? t.title} ${t.rating}/10`
                : t.type === "award" ? t.title : `${t.title}${t.rating ? ` · ${"★".repeat(t.rating)}${"☆".repeat(5 - t.rating)}` : ""}`}
            </p>
            {t.body && <p className="text-[15px] text-ink">{t.body}</p>}
          </li>
        );
      })}
    </ol>
  );
}

const PAY_STATUS = {
  paid: { label: "Paid", cls: "bg-good/12 text-good" },
  pending: { label: "Payment in progress", cls: "bg-brand/10 text-brand" },
  partial: { label: "Part paid", cls: "bg-warn/15 text-warn" },
  unpaid: { label: "Unpaid", cls: "bg-bad/10 text-bad" },
  none: { label: "No fee set", cls: "bg-page text-slate" },
};

/** The term fee & M-PESA details configured by Admins, plus inline Airtable registration/STK M-PESA form. */
export function PaymentCard({ o, childName, preview, onPaid }: { o: Overview; childName: string; preview?: boolean; onPaid: () => void }) {
  const [open, setOpen] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const p = o.payment;
  const s = PAY_STATUS[p.status];
  const number = p.method === "till" ? p.till : p.paybill;
  return (
    <section aria-label="Payment status" className="sheet">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate">{p.termLabel || "Fees"}</p>
          {p.status === "none" ? (
            <>
              <p className="display mt-1 text-[2.2rem] text-slate">No fee set yet</p>
              <p className="text-sm text-slate">The school will post this term's fee here.</p>
            </>
          ) : (
            <>
              <p className={`display mt-1 text-[2.2rem] ${p.balance > 0 ? "extrude text-navy" : "extrude-good text-good"}`}>
                {p.balance > 0 ? money(p.balance, p.currency) : p.termFee ? money(p.termFee, p.currency) : money(0, p.currency)}
              </p>
              <p className="text-sm text-slate">
                {p.balance > 0 ? "Due" : "Paid"}{p.termFee ? ` · fee ${money(p.termFee, p.currency)}` : ""}
                {p.deadline && p.balance > 0 ? ` · by ${shortDate(p.deadline)}` : ""}
              </p>
            </>
          )}
        </div>
        <span className={`chip mt-1 ${s.cls}`}>{s.label}</span>
      </div>
      {number && (
        <dl className="mt-3 grid grid-cols-1 gap-2 rounded-xl bg-page p-3 text-sm sm:grid-cols-2">
          <div><dt className="text-slate">M-PESA {p.method === "till" ? "Till" : "Paybill"}</dt><dd className="font-bold text-navy">{number}</dd></div>
          {p.method === "paybill" && <div><dt className="text-slate">Account reference</dt><dd className="font-bold text-navy">{p.accountReference}</dd></div>}
        </dl>
      )}
      {p.instructions && <p className="mt-3 text-[15px] text-ink">{p.instructions}</p>}
      <div className="mt-4 grid gap-2">
        {p.balance > 0 && p.mpesaEnabled && !preview && (
          <button className="btn h-12 w-full bg-[#1f8a3b] text-base text-white hover:bg-[#1a7733]" onClick={() => setOpen(true)}>
            <Smartphone className="h-5 w-5" aria-hidden /> Pay {money(p.balance, p.currency)} with M-PESA
          </button>
        )}
        {o.airtableFormUrl && !preview && (
          <button type="button" className="btn-ghost h-11 w-full" onClick={() => setShowForm((v) => !v)}>
            <ExternalLink className="h-4 w-4" aria-hidden /> {showForm ? "Hide" : "Open"} Session Registration & STK M-PESA Form
          </button>
        )}
      </div>
      {showForm && o.airtableFormUrl && !preview && (
        <div className="mt-4">
          <AirtableForm url={o.airtableFormUrl} schoolName={o.player.intramuralName} />
        </div>
      )}
      {p.balance > 0 && preview && <p className="mt-3 text-sm text-slate">The parent sees a "Pay with M-PESA" button and the registration form here.</p>}
      <MpesaModal open={open} onClose={() => setOpen(false)} playerId={o.player.id} childName={childName}
        amount={p.balance} currency={p.currency} onPaid={onPaid} />
    </section>
  );
}
