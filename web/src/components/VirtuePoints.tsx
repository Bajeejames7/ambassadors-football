import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Minus, Plus } from "lucide-react";
import { enqueue, flush } from "../lib/offline";
import { dateTime12 } from "../lib/format";

export interface VirtueTeamScore {
  id: string;
  name: string;
  color: string;
  points?: number;
  today?: number;
  week?: number;
}

export interface VirtueLogEntry {
  id: number;
  team: string;
  points: number;
  createdAt: string;
  recordedBy?: string | null;
}

/** Same buttons as the Rafiki Games house points: -50 corrects a mistake, the rest are awards. */
const AMOUNTS = [-50, 50, 100, 200];

/**
 * One card per virtue team with the point buttons. Works offline: points queue on the
 * phone and sync when the connection is back.
 */
export function VirtuePointsBoard({
  intramuralId, teams, sessionId, log, canAward = true,
}: {
  intramuralId: number;
  teams: VirtueTeamScore[];
  sessionId?: number | null;
  log?: VirtueLogEntry[];
  canAward?: boolean;
}) {
  const qc = useQueryClient();
  const [flash, setFlash] = useState<{ team: string; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const max = Math.max(1, ...teams.map((t) => t.points ?? 0));
  const ranked = [...teams].sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
  const nameOf = (id: string) => teams.find((t) => t.id === id)?.name ?? id;

  const give = async (t: VirtueTeamScore, amount: number) => {
    if (amount < 0 && !confirm(`Take 50 points from ${t.name}? Use this to correct a mistake.`)) return;
    setBusy(`${t.id}${amount}`);
    try {
      await enqueue(
        "tally",
        { intramuralId, sessionId: sessionId ?? null, kind: "virtue_points", team: t.id, points: amount },
        `${amount > 0 ? "+" : ""}${amount} for ${t.name}`,
      );
      setFlash({ team: t.id, text: `${amount > 0 ? "+" : ""}${amount}` });
      setTimeout(() => setFlash(null), 1400);
      await flush().catch(() => {});
      await qc.invalidateQueries({ queryKey: ["tally", intramuralId] });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {ranked.map((t, rank) => (
          <li key={t.id} className="sheet relative overflow-hidden !p-0">
            <div className="h-1.5" style={{ background: t.color }} aria-hidden />
            <div className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="flex items-center gap-2 font-bold text-navy">
                    <span className="h-3 w-3 rounded-full" style={{ background: t.color }} aria-hidden />
                    {t.name}
                    {rank === 0 && (t.points ?? 0) > 0 && <span className="chip bg-warn/15 text-warn">Leading</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-slate">
                    Today {t.today ?? 0} · This week {t.week ?? 0}
                  </p>
                </div>
                <p className="display text-[2.2rem] leading-none text-navy">{t.points ?? 0}</p>
              </div>
              <div className="mt-2 h-2.5 rounded-full bg-page">
                <div className="h-2.5 rounded-full transition-all" style={{ width: `${((t.points ?? 0) / max) * 100}%`, background: t.color }} />
              </div>
              {canAward && (
                <div className="mt-3 grid grid-cols-4 gap-1.5">
                  {AMOUNTS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      disabled={busy !== null}
                      onClick={() => give(t, a)}
                      className={`inline-flex min-h-11 items-center justify-center gap-0.5 rounded-xl text-sm font-bold ring-1 transition active:scale-95 disabled:opacity-50 ${
                        a < 0 ? "text-bad ring-bad/30 hover:bg-bad/5" : "text-white ring-transparent hover:brightness-110"
                      }`}
                      style={a > 0 ? { background: t.color } : undefined}
                      aria-label={`${a > 0 ? "Add" : "Remove"} ${Math.abs(a)} points ${a > 0 ? "to" : "from"} ${t.name}`}
                    >
                      {a < 0 ? <Minus className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      {Math.abs(a)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {flash?.team === t.id && (
              <span className="display pointer-events-none absolute right-4 top-3 animate-bounce text-2xl" style={{ color: t.color }}>
                {flash.text}
              </span>
            )}
          </li>
        ))}
      </ul>

      {log && log.length > 0 && (
        <details className="sheet mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-navy">Points log (who gave what)</summary>
          <ul className="mt-2 divide-y divide-line">
            {log.map((e) => (
              <li key={e.id} className="flex items-baseline justify-between gap-2 py-1.5">
                <span>
                  <span className={`font-bold ${e.points < 0 ? "text-bad" : "text-good"}`}>{e.points > 0 ? "+" : ""}{e.points}</span>{" "}
                  {nameOf(e.team)}
                  <span className="text-slate"> · {e.recordedBy ?? "Coach"}</span>
                </span>
                <span className="shrink-0 text-xs text-slate">{dateTime12(e.createdAt)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
