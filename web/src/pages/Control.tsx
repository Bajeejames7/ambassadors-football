import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, LoaderCircle, Lock, Smartphone } from "lucide-react";
import { api } from "../lib/api";
import { money } from "../lib/format";
import { Empty, ErrorNote, Notice, SectionTitle, Spinner } from "../components/ui";

// ---- Privilege Control (Super Admin only) ---------------------------------------------------

interface Privileges { options: { key: string; label: string }[]; admins: { id: number; name: string; email: string; status: string; restrictions: string[] }[] }

/**
 * Admins have every Super Admin power by default. Untick a power to switch it
 * off for that one Admin; the server blocks it and the app hides it.
 */
export function PrivilegeControl() {
  const q = useQuery({ queryKey: ["privileges"], queryFn: () => api<Privileges>("/control/privileges") });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorNote error={q.error} />;
  const { options, admins } = q.data!;
  return (
    <>
      <p className="mb-3 text-[15px] text-slate">
        Admins can do everything a Super Admin can, until you switch a power off here. Changes apply the next time they open the app.
        Only you can change Admin accounts and the payment details.
      </p>
      {admins.length === 0 ? <Empty>No Admins yet. Make someone an Admin in Staff & Coaches.</Empty> : (
        <ul className="grid gap-3">
          {admins.map((a) => <AdminPrivileges key={a.id} admin={a} options={options} />)}
        </ul>
      )}
    </>
  );
}

function AdminPrivileges({ admin, options }: { admin: Privileges["admins"][number]; options: Privileges["options"] }) {
  const qc = useQueryClient();
  const [off, setOff] = useState<string[]>(admin.restrictions);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const dirty = [...off].sort().join() !== [...admin.restrictions].sort().join();
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api(`/control/privileges/${admin.id}`, { method: "PUT", body: { restrictions: off } });
      await qc.invalidateQueries({ queryKey: ["privileges"] });
      setMsg({ tone: "good", text: off.length ? `Saved. ${off.length} power${off.length === 1 ? "" : "s"} switched off.` : "Saved. Same powers as a Super Admin." });
    } catch (e) {
      setMsg({ tone: "bad", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="sheet">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-bold text-navy">{admin.name}</p>
        <p className="text-sm text-slate">{off.length === 0 ? "Full Super Admin powers" : `${options.length - off.length} of ${options.length} powers on`}</p>
      </div>
      <p className="truncate text-sm text-slate">{admin.email}</p>
      <ul className="mt-3 grid gap-1 sm:grid-cols-2">
        {options.map((o) => {
          const on = !off.includes(o.key);
          return (
            <li key={o.key}>
              <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-[15px] hover:bg-page">
                <input type="checkbox" className="h-5 w-5" checked={on}
                  onChange={() => setOff(on ? [...off, o.key] : off.filter((k) => k !== o.key))} />
                <span className={on ? "text-ink" : "text-slate line-through"}>{o.label}</span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex items-center gap-3">
        <button className="btn-primary" disabled={!dirty || busy} onClick={save}>
          {busy && <LoaderCircle className="h-4 w-4 animate-spin" />} Save
        </button>
        {off.length > 0 && <button className="min-h-11 px-2 text-sm font-semibold text-brand" onClick={() => setOff([])}>Turn everything back on</button>}
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </li>
  );
}

// ---- Payment Configuration & registration link ------------------------------------------------

interface Config {
  intramuralId: number; name: string; shortCode: string; programMode: "school" | "club"; currency: string;
  termLabel: string | null; feeAmount: number | null; method: "paybill" | "till"; paybill: string; till: string;
  accountRefFormat: string; deadline: string | null; instructions: string; updatedAt: string | null; formUrl: string;
}
interface ConfigData { canEdit: boolean; configs: Config[]; registration: { url: string } }

export function PaymentConfiguration() {
  const q = useQuery({ queryKey: ["payment-config"], queryFn: () => api<ConfigData>("/control/payment-config") });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorNote error={q.error} />;
  const { canEdit, configs, registration } = q.data!;
  return (
    <>
      {!canEdit && (
        <p className="mb-3 flex items-center gap-2 rounded-xl bg-white/90 p-3 text-sm font-semibold text-slate">
          <Lock className="h-4 w-4" aria-hidden /> Only the Super Admin can change payment details and the registration link.
        </p>
      )}
      <RegistrationLink url={registration.url} canEdit={canEdit} />
      <DarajaConfigCard canEdit={canEdit} />
      <SectionTitle>Fees and M-PESA details, per school or club</SectionTitle>
      <p className="mb-3 text-sm text-white/80">Parents see exactly these details on their payment card, and the M-PESA prompt is always for this fee.</p>
      <ul className="grid gap-3">
        {configs.map((c) => <ConfigCard key={c.intramuralId} c={c} canEdit={canEdit} />)}
      </ul>
    </>
  );
}

function RegistrationLink({ url, canEdit }: { url: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const [value, setValue] = useState(url);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("/control/registration", { method: "PUT", body: { url: value.trim() } });
      await qc.invalidateQueries({ queryKey: ["payment-config"] });
      setMsg({ tone: "good", text: "Saved. The Register a Child button now opens this link." });
    } catch (err) {
      setMsg({ tone: "bad", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="sheet">
      <label className="font-bold text-navy" htmlFor="reg-url">Register a Child link</label>
      <p className="text-sm text-slate">
        The registration form parents use for new children (for example your Airtable form). It opens from the big
        Register a Child button on the parent portal and its sign-in page.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <input id="reg-url" className="field min-w-0 flex-1" type="url" placeholder="https://airtable.com/…" value={value}
          onChange={(e) => setValue(e.target.value)} disabled={!canEdit} />
        {canEdit && <button className="btn-primary" disabled={busy || value.trim() === url}>{busy && <LoaderCircle className="h-4 w-4 animate-spin" />} Save</button>}
        {url && <a className="btn-ghost" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Open</a>}
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </form>
  );
}

interface DarajaConfig {
  mode: "mock" | "sandbox" | "production";
  shortcode: string;
  consumerKey: string;
  hasConsumerSecret: boolean;
  hasPasskey: boolean;
  callbackBaseUrl: string;
  callbackUrl?: string;
  configured?: boolean;
  updatedAt?: string | null;
}

function DarajaConfigCard({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["daraja-config"], queryFn: () => api<DarajaConfig>("/control/daraja") });
  const [f, setF] = useState({
    mode: "mock" as "mock" | "sandbox" | "production",
    shortcode: "",
    consumerKey: "",
    consumerSecret: "",
    passkey: "",
    callbackBaseUrl: "",
  });
  const [synced, setSynced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  useEffect(() => {
    if (q.data && !synced) {
      setF({
        mode: q.data.mode ?? "mock",
        shortcode: q.data.shortcode ?? "",
        consumerKey: q.data.consumerKey ?? "",
        consumerSecret: "",
        passkey: "",
        callbackBaseUrl: q.data.callbackBaseUrl ?? "",
      });
      setSynced(true);
    }
  }, [q.data, synced]);

  const d = q.data;
  const isMock = (d?.mode ?? f.mode) === "mock";
  const isConfigured =
    d?.configured ??
    (isMock || Boolean(d?.shortcode && d?.consumerKey && d?.hasConsumerSecret && d?.hasPasskey));

  const statusBadge = isMock
    ? { label: "Mock / Demo mode", cls: "bg-warn/15 text-warn" }
    : isConfigured
      ? { label: `Configured · ${d?.mode === "production" ? "Production" : "Sandbox"}`, cls: "bg-good/15 text-good" }
      : { label: "Credentials incomplete", cls: "bg-bad/10 text-bad" };

  const [testing, setTesting] = useState(false);
  const test = async () => {
    setTesting(true);
    setMsg(null);
    try {
      const r = await api<{ ok: boolean; message: string }>("/control/daraja/test", { method: "POST", body: {} });
      setMsg({ tone: r.ok ? "good" : "bad", text: r.message });
    } catch (err) {
      setMsg({ tone: "bad", text: (err as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const body: Record<string, unknown> = {
        mode: f.mode,
        shortcode: f.shortcode.trim(),
        consumerKey: f.consumerKey.trim(),
        callbackBaseUrl: f.callbackBaseUrl.trim(),
      };
      if (f.consumerSecret.trim()) body.consumerSecret = f.consumerSecret.trim();
      if (f.passkey.trim()) body.passkey = f.passkey.trim();
      const updated = await api<DarajaConfig>("/control/daraja", { method: "PUT", body });
      setF({
        mode: updated.mode ?? f.mode,
        shortcode: updated.shortcode ?? f.shortcode.trim(),
        consumerKey: updated.consumerKey ?? f.consumerKey.trim(),
        consumerSecret: "",
        passkey: "",
        callbackBaseUrl: updated.callbackBaseUrl ?? f.callbackBaseUrl.trim(),
      });
      await qc.invalidateQueries({ queryKey: ["daraja-config"] });
      setMsg({ tone: "good", text: "M-PESA Daraja configuration saved." });
    } catch (err) {
      setMsg({ tone: "bad", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="sheet mt-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-bold text-navy">
            <Smartphone className="h-4 w-4 text-good" aria-hidden /> M-PESA Daraja API Configuration
          </p>
          <p className="mt-0.5 text-sm text-slate">
            Lipa Na M-PESA Online (STK Push) for every parent payment. Saved secrets are kept on the server and never shown again.
          </p>
          <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-sm text-slate">
            <li>Once Safaricom approves your Daraja app (Go Live), choose <b>Production</b>.</li>
            <li>Enter the Business Shortcode, Consumer Key, Consumer Secret and Passkey from the Daraja portal.</li>
            <li>Save, then press <b>Test connection</b>. Set each school's Paybill or Till under payment settings below.</li>
          </ol>
        </div>
        {!q.isLoading && <span className={`chip shrink-0 ${statusBadge.cls}`}>{statusBadge.label}</span>}
      </div>

      {q.isLoading ? (
        <div className="py-4 text-sm text-slate">Loading Daraja settings…</div>
      ) : q.error ? (
        <Notice tone="bad">{(q.error as Error).message}</Notice>
      ) : (
        <fieldset disabled={!canEdit} className="mt-4 grid gap-3">
          <div>
            <span className="label">Environment</span>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Daraja environment">
              {([
                ["mock", "Mock / Demo"],
                ["sandbox", "Sandbox"],
                ["production", "Production"],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  role="radio"
                  aria-checked={f.mode === val}
                  onClick={() => setF((x) => ({ ...x, mode: val }))}
                  className={`min-h-11 rounded-xl px-3 py-2 text-sm font-bold ring-1 ${
                    f.mode === val ? "bg-navy text-white ring-navy" : "bg-white text-slate ring-line hover:bg-page"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="daraja-shortcode">Business Shortcode</label>
              <input
                id="daraja-shortcode"
                className="field"
                inputMode="numeric"
                placeholder="e.g. 174379"
                value={f.shortcode}
                onChange={(e) => setF((x) => ({ ...x, shortcode: e.target.value.replace(/\D/g, "") }))}
              />
            </div>
            <div>
              <label className="label" htmlFor="daraja-key">Consumer Key</label>
              <input
                id="daraja-key"
                className="field"
                autoComplete="off"
                placeholder="Safaricom Daraja consumer key"
                value={f.consumerKey}
                onChange={(e) => setF((x) => ({ ...x, consumerKey: e.target.value }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="daraja-secret">Consumer Secret</label>
              <input
                id="daraja-secret"
                type="password"
                className="field"
                autoComplete="new-password"
                placeholder={d?.hasConsumerSecret ? "Saved — leave blank to keep" : "Enter consumer secret"}
                value={f.consumerSecret}
                onChange={(e) => setF((x) => ({ ...x, consumerSecret: e.target.value }))}
              />
            </div>
            <div>
              <label className="label" htmlFor="daraja-passkey">Passkey</label>
              <input
                id="daraja-passkey"
                type="password"
                className="field"
                autoComplete="new-password"
                placeholder={d?.hasPasskey ? "Saved — leave blank to keep" : "Enter Lipa Na M-PESA passkey"}
                value={f.passkey}
                onChange={(e) => setF((x) => ({ ...x, passkey: e.target.value }))}
              />
            </div>
          </div>

          <div>
            {d?.callbackUrl && (
              <p className="mb-2 rounded-lg bg-page px-3 py-2 text-xs text-slate">
                Safaricom sends payment confirmations to <code className="break-all text-navy">{d.callbackUrl}</code>. This is set automatically.
              </p>
            )}
            <label className="label" htmlFor="daraja-callback">Callback Base URL override (optional)</label>
            <input
              id="daraja-callback"
              type="url"
              className="field"
              placeholder="https://your-domain.com"
              value={f.callbackBaseUrl}
              onChange={(e) => setF((x) => ({ ...x, callbackBaseUrl: e.target.value }))}
            />
            <p className="mt-1 text-xs text-slate">Leave empty to use the app's own address. Only fill this in if the app moves to a different domain.</p>
          </div>

          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={busy}>
                {busy && <LoaderCircle className="h-4 w-4 animate-spin" />} Save Daraja config
              </button>
              <button type="button" className="btn-ghost" disabled={busy || testing} onClick={test}>
                {testing && <LoaderCircle className="h-4 w-4 animate-spin" />} Test connection
              </button>
            </div>
          )}
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        </fieldset>
      )}
    </form>
  );
}

function ConfigCard({ c, canEdit }: { c: Config; canEdit: boolean }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    termLabel: c.termLabel ?? "",
    feeAmount: c.feeAmount ? String(Math.round(Number(c.feeAmount))) : "",
    method: c.method,
    paybill: c.paybill,
    till: c.till,
    accountRefFormat: c.accountRefFormat,
    deadline: c.deadline ?? "",
    instructions: c.instructions,
    formUrl: c.formUrl,
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const example = (f.accountRefFormat || "{CODE}-{CHILD}").replaceAll("{CODE}", c.shortCode).replaceAll("{CHILD}", "AMANI").replaceAll("{ID}", "42").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api(`/control/payment-config/${c.intramuralId}`, {
        method: "PUT",
        body: {
          termLabel: f.termLabel.trim(), feeAmount: f.feeAmount ? Number(f.feeAmount) : null, method: f.method,
          paybill: f.paybill.trim(), till: f.till.trim(), accountRefFormat: f.accountRefFormat.trim(),
          deadline: f.deadline || null, instructions: f.instructions, formUrl: f.formUrl.trim(),
        },
      });
      await qc.invalidateQueries({ queryKey: ["payment-config"] });
      await qc.invalidateQueries({ queryKey: ["payments", c.intramuralId] });
      setMsg({ tone: "good", text: "Saved. Every child's term fee now uses this amount." });
    } catch (err) {
      setMsg({ tone: "bad", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="sheet">
      <form onSubmit={save}>
        <fieldset disabled={!canEdit} className="grid gap-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="font-bold text-navy">{c.name}</p>
            <span className="text-sm text-slate">{c.feeAmount ? `${money(Number(c.feeAmount), c.currency)} · ${c.termLabel}` : "No fee set"}</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor={`t-${c.intramuralId}`}>{c.programMode === "club" ? "Camp or term" : "Term"}</label>
              <input id={`t-${c.intramuralId}`} className="field" placeholder={c.programMode === "club" ? "Summer Camp 2027" : "Term 1 2027"} value={f.termLabel} onChange={(e) => set("termLabel", e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor={`a-${c.intramuralId}`}>Fee ({c.currency})</label>
              <input id={`a-${c.intramuralId}`} className="field" inputMode="numeric" placeholder="3000" value={f.feeAmount} onChange={(e) => set("feeAmount", e.target.value.replace(/\D/g, ""))} />
            </div>
          </div>
          <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[auto_1fr]">
            <div>
              <span className="label">Paid to</span>
              <div className="inline-flex rounded-xl bg-page p-1 ring-1 ring-line" role="radiogroup" aria-label="M-PESA method">
                {(["paybill", "till"] as const).map((m) => (
                  <label key={m} className={`flex min-h-11 cursor-pointer items-center rounded-lg px-3.5 py-2 text-sm font-bold ${f.method === m ? "bg-navy text-white" : "text-slate"}`}>
                    <input type="radio" className="sr-only" checked={f.method === m} onChange={() => set("method", m)} />{m === "paybill" ? "Paybill" : "Till"}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="label" htmlFor={`n-${c.intramuralId}`}>{f.method === "paybill" ? "Paybill number" : "Till number"}</label>
              <input id={`n-${c.intramuralId}`} className="field" inputMode="numeric" value={f.method === "paybill" ? f.paybill : f.till}
                onChange={(e) => set(f.method, e.target.value.replace(/\D/g, ""))} />
            </div>
          </div>
          {f.method === "paybill" && (
            <div>
              <label className="label" htmlFor={`r-${c.intramuralId}`}>Account reference format</label>
              <input id={`r-${c.intramuralId}`} className="field" value={f.accountRefFormat} onChange={(e) => set("accountRefFormat", e.target.value)} />
              <p className="mt-1 text-xs text-slate">Use {"{CODE}"} for the school code, {"{CHILD}"} for the child's first name, {"{ID}"} for their number. Example: <strong>{example}</strong> (12 characters at most).</p>
            </div>
          )}
          <div>
            <label className="label" htmlFor={`d-${c.intramuralId}`}>Payment deadline</label>
            <input id={`d-${c.intramuralId}`} className="field" type="date" value={f.deadline} onChange={(e) => set("deadline", e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor={`i-${c.intramuralId}`}>Instructions for parents</label>
            <textarea id={`i-${c.intramuralId}`} className="field min-h-20" value={f.instructions} onChange={(e) => set("instructions", e.target.value)} placeholder="What the fee covers, and who to ask about payment plans." />
          </div>
          <div>
            <label className="label" htmlFor={`f-${c.intramuralId}`}>This school's registration form link</label>
            <input id={`f-${c.intramuralId}`} className="field" type="url" placeholder="https://airtable.com/…" value={f.formUrl} onChange={(e) => set("formUrl", e.target.value)} />
          </div>
          {canEdit && <button className="btn-primary justify-self-start" disabled={busy}>{busy && <LoaderCircle className="h-4 w-4 animate-spin" />} Save {c.shortCode}</button>}
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        </fieldset>
      </form>
    </li>
  );
}
