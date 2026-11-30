import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { cached } from "../lib/offline";
import { money, shortDate, time12, WEEKDAYS } from "../lib/format";
import { Crest, Empty, ErrorNote, PageTitle, Spinner } from "../components/ui";
import { AirtableForm } from "../components/AirtableForm";

interface Program {
  id: number;
  name: string;
  shortCode: string;
  color: string;
  logo: string;
  kind: string;
  programMode: "school" | "club";
  sessionWeekday: number;
  sessionStart: string;
  sessionEnd: string;
  location: string;
  dressCode?: string;
  requirements?: { kit?: string; gearRules?: string; arrivalTime?: string; fieldRules?: string; notes?: string };
  currency?: string;
  termLabel?: string | null;
  feeAmount?: number | null;
  paymentMethod?: "paybill" | "till";
  paybill?: string;
  till?: string;
  accountRefFormat?: string;
  paymentDeadline?: string | null;
  paymentInstructions?: string;
  formUrl: string | null;
  mine: boolean;
}

/**
 * Register & Pay: the parent picks a school or club and sees its Admin-configured
 * M-PESA Payment Details, Intramural Requirements, and embedded Airtable registration form.
 */
export function RegisterPage() {
  const [params, setParams] = useSearchParams();
  const q = useQuery({ queryKey: ["programs"], queryFn: () => cached<Program[]>("/parent/programs") });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const programs = q.data!;
  const chosen = programs.find((p) => p.id === Number(params.get("school"))) ?? programs.find((p) => p.mine) ?? programs[0];
  const payNum = chosen ? (chosen.paymentMethod === "till" ? chosen.till : chosen.paybill) : "";
  const req = chosen?.requirements ?? {};
  return (
    <>
      <PageTitle banner title="Register & pay" sub="Choose the school or club to view M-PESA details, requirements, and the registration form." />
      <div className="-mx-3.5 mb-4 flex gap-3 overflow-x-auto px-3.5 pb-4 pt-1 sm:-mx-5 sm:px-5" role="tablist" aria-label="Schools and clubs">
        {programs.map((p) => (
          <button key={p.id} role="tab" aria-selected={p.id === chosen?.id}
            ref={p.id === chosen?.id ? (el) => el?.scrollIntoView({ block: "nearest", inline: "center" }) : undefined}
            onClick={() => setParams({ school: String(p.id) }, { replace: true })}
            className="token flex min-h-12 shrink-0 items-center gap-2 rounded-2xl py-2 pl-2 pr-4 text-left text-navy">
            <Crest i={p} size={34} />
            <span>
              <span className="block text-[15px] font-bold leading-tight">{p.name}</span>
              <span className="block text-xs opacity-75">{p.mine ? "Your child's" : p.programMode === "school" ? "School" : "Club"}</span>
            </span>
          </button>
        ))}
      </div>
      {chosen ? (
        <div className="grid gap-4">
          <div className="sheet grid gap-2 text-sm">
            <p className="font-bold text-navy">{chosen.name}</p>
            <p className="text-slate">
              {WEEKDAYS[chosen.sessionWeekday]}s, {time12(chosen.sessionStart)} – {time12(chosen.sessionEnd)}{chosen.location ? ` · ${chosen.location}` : ""}
            </p>
            {(req.kit || chosen.dressCode) && <p><span className="font-semibold text-navy">Kit:</span> {req.kit || chosen.dressCode}</p>}
            {req.gearRules && <p><span className="font-semibold text-navy">Gear:</span> {req.gearRules}</p>}
            {req.arrivalTime && <p><span className="font-semibold text-navy">Arrival:</span> {req.arrivalTime}</p>}
            {req.fieldRules && <p><span className="font-semibold text-navy">Field rules:</span> {req.fieldRules}</p>}
          </div>
          {(payNum || chosen.feeAmount || chosen.paymentInstructions) && (
            <div className="sheet grid gap-2 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-bold text-navy">M-PESA payment details{chosen.termLabel ? ` · ${chosen.termLabel}` : ""}</p>
                {chosen.feeAmount && <span className="display text-xl text-navy">{money(Number(chosen.feeAmount), chosen.currency ?? "KES")}</span>}
              </div>
              {payNum && (
                <dl className="grid grid-cols-1 gap-2 rounded-xl bg-page p-3 sm:grid-cols-2">
                  <div><dt className="text-xs text-slate">M-PESA {chosen.paymentMethod === "till" ? "Till" : "Paybill"}</dt><dd className="font-bold text-navy">{payNum}</dd></div>
                  {chosen.paymentMethod !== "till" && (
                    <div><dt className="text-xs text-slate">Account reference</dt><dd className="font-bold text-navy">{chosen.accountRefFormat || `${chosen.shortCode}-CHILD`}</dd></div>
                  )}
                </dl>
              )}
              {chosen.paymentDeadline && <p className="text-xs text-slate">Payment deadline: {shortDate(chosen.paymentDeadline)}</p>}
              {chosen.paymentInstructions && <p className="text-[15px] text-ink">{chosen.paymentInstructions}</p>}
            </div>
          )}
          {chosen.formUrl ? (
            <AirtableForm url={chosen.formUrl} schoolName={chosen.name} />
          ) : (
            <Empty>{chosen.name} hasn't added its registration form yet. Ask the coordinator.</Empty>
          )}
        </div>
      ) : (
        <Empty>No schools or clubs are open for registration yet.</Empty>
      )}
    </>
  );
}
