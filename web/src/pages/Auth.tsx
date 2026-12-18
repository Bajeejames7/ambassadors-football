import { useEffect, useState } from "react";
import { cssPhoto } from "../lib/photos";
import { Link, useNavigate } from "react-router-dom";
import { LoaderCircle } from "lucide-react";
import { api } from "../lib/api";
import { asset } from "../lib/base";
import { useAuth, type Me } from "../lib/auth";
import { Notice } from "../components/ui";
import { InstallApp } from "../components/InstallApp";
import { GlobalFooter } from "../components/GlobalFooter";
import { IN_PARENT_PORTAL, PORTAL_PATH, STAFF_PATH } from "../lib/portal";
import { RegisterChildButton } from "./Portal";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-clip text-white">
      <div
        aria-hidden
        className="fixed inset-0 -z-10 bg-navy bg-cover bg-center"
        style={{
          backgroundImage: `linear-gradient(135deg, rgba(15, 33, 71, 0.92), rgba(15, 33, 71, 0.78)), ${cssPhoto("kidsPlaying")}, var(--hero-url, none)`,
        }}
      />
      <div className="relative mx-auto flex min-h-[100dvh] max-w-md flex-col px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(2rem+env(safe-area-inset-top))] sm:px-5">
        <svg className="pointer-events-none absolute -right-24 top-8 h-80 w-80 opacity-[0.09]" viewBox="0 0 200 200" aria-hidden>
          <circle cx="100" cy="100" r="70" fill="none" stroke="white" strokeWidth="3" />
          <line x1="100" y1="0" x2="100" y2="200" stroke="white" strokeWidth="3" />
          <circle cx="100" cy="100" r="4" fill="white" />
        </svg>
        <img src={asset("logo.jpg")} alt="" className="h-16 w-16 rounded-xl" />
        <h1 className="display mt-6 text-[2.8rem] sm:text-[3.3rem]">Football.<br />Faith.<br />Future.</h1>
        <p className="mt-3 text-[15px] text-white/80">
          {IN_PARENT_PORTAL
            ? "Parent portal: your child's sessions, progress, coach feedback and fees."
            : "Ambassadors Football for coaches, coordinators and headmasters."}
        </p>
        {IN_PARENT_PORTAL && <div className="mt-6"><RegisterChildButton /></div>}
        <div className="mt-6 rounded-[26px] bg-white p-5 text-ink">{children}</div>
        <div className="mt-4 text-ink"><InstallApp /></div>
        <p className="mt-6 text-center text-sm text-white/70">
          <Link to="/privacy" className="underline">Privacy policy</Link> · <Link to="/delete-account" className="underline">Delete an account</Link>
        </p>
        <GlobalFooter tone="dark" className="mt-auto pt-6" />
      </div>
    </div>
  );
}

interface DemoAccount {
  role: string;
  label?: string;
  email: string;
  password?: string;
}
interface DemoInfo {
  demo: boolean;
  password?: string;
  accounts?: DemoAccount[];
}

export function LoginPage() {
  const { signIn } = useAuth();
  const nav = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState<DemoInfo | null>(null);
  const [door, setDoor] = useState<"" | "use_parent_portal" | "use_staff_login">("");
  useEffect(() => {
    api<DemoInfo>("/info").then(setDemo).catch(() => {});
  }, []);
  const signInAs = async (id: string, pw: string) => {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ token: string; me: Me }>("/auth/login", { method: "POST", body: { identifier: id, password: pw, portal: IN_PARENT_PORTAL ? "parents" : "staff" } });
      signIn(r.token, r.me);
      nav("/");
    } catch (err) {
      setError((err as Error).message);
      setDoor((err as { body?: { code?: string } }).body?.code as typeof door ?? "");
    } finally {
      setBusy(false);
    }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api<{ token: string; me: Me }>("/auth/login", { method: "POST", body: { identifier, password, portal: IN_PARENT_PORTAL ? "parents" : "staff" } });
      signIn(r.token, r.me);
      nav("/");
    } catch (err) {
      setError((err as Error).message);
      setDoor((err as { body?: { code?: string } }).body?.code as typeof door ?? "");
    } finally {
      setBusy(false);
    }
  };
  const accounts = (demo?.accounts ?? []).filter((a) => (a.role.toLowerCase() === "parent") === IN_PARENT_PORTAL);
  return (
    <Shell>
      <form onSubmit={submit} className="grid gap-4">
        <h2 className="condensed text-2xl text-navy">{IN_PARENT_PORTAL ? "Parent sign in" : "Staff sign in"}</h2>
        <div>
          <label className="label" htmlFor="id">Email or phone</label>
          <input id="id" className="field" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="pw">Password</label>
          <input id="pw" className="field" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        {door === "use_parent_portal" && <a href={`${PORTAL_PATH}/`} className="btn-blue h-11">Open the parent portal</a>}
        {door === "use_staff_login" && <a href={STAFF_PATH} className="btn-blue h-11">Open the staff sign-in</a>}
        <button className="btn-primary h-12" disabled={busy}>{busy && <LoaderCircle className="h-4 w-4 animate-spin" />} Sign in</button>
        <p className="rounded-xl bg-page px-3.5 py-2.5 text-center text-xs leading-relaxed text-slate">
          Parent, Coach & Headmaster accounts are provisioned by Ambassadors Football staff. Contact your administrator if you need access.
        </p>
        <p className="text-center text-sm text-slate">
          {IN_PARENT_PORTAL
            ? <>Coach, admin or headmaster? <a href={STAFF_PATH} className="font-semibold text-brand">Staff sign-in</a></>
            : <>Parent? <a href={`${PORTAL_PATH}/`} className="font-semibold text-brand">Open the parent portal</a></>}
        </p>
      </form>
      {demo?.demo && accounts.length > 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <p className="font-bold text-navy">Try the demo</p>
          <p className="text-sm text-slate">Sample data only. Sign in as:</p>
          <div className={`mt-3 grid gap-2 ${accounts.length > 1 ? "grid-cols-1 sm:grid-cols-2" : ""}`}>
            {accounts.map((a) => (
              <button
                key={a.email}
                type="button"
                disabled={busy}
                onClick={() => signInAs(a.email, a.password ?? demo.password!)}
                className="min-h-11 rounded-xl px-3 py-2.5 text-left ring-1 ring-line hover:bg-page disabled:opacity-50"
              >
                <span className="block text-[14px] font-bold leading-snug text-navy">{a.label ?? a.role}</span>
                <span className="block truncate text-xs text-slate">{a.email}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Shell>
  );
}

function Doc({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-page">
      <header className="bg-navy px-5 pb-6 text-white" style={{ paddingTop: "calc(1.5rem + env(safe-area-inset-top))" }}>
        <div className="mx-auto max-w-2xl">
          <Link to="/" className="text-sm text-white/75 underline">Ambassadors Football</Link>
          <h1 className="display mt-2 text-[2.4rem]">{title}</h1>
        </div>
      </header>
      <article className="mx-auto w-full max-w-2xl flex-1 px-5 py-8 text-[16px] leading-relaxed text-ink [&_h2]:condensed [&_h2]:mt-7 [&_h2]:text-xl [&_li]:mt-1 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
        {children}
      </article>
      <GlobalFooter tone="light" className="mt-auto pb-[calc(1rem+env(safe-area-inset-bottom))]" />
    </div>
  );
}

export function PrivacyPage() {
  return (
    <Doc title="Privacy policy">
      <p>Last updated: 20 November 2026. This policy explains what the Ambassadors Football app collects, why, and the choices you have. The app is used by coaches, coordinators, headmasters and parents of children who play in our school intramurals and clubs.</p>
      <h2>Children's information</h2>
      <p>Children do not create accounts. A coordinator or coach registers a child, usually from the school's registration form. For each child we keep:</p>
      <ul>
        <li>name, age group, team and, if given, date of birth;</li>
        <li>parent or guardian name, email and phone;</li>
        <li>medical notes the parent chose to share, so coaches can keep the child safe;</li>
        <li>attendance, coach feedback, character and virtue scores, awards, and injury reports.</li>
      </ul>
      <p>Only the child's own verified parents and the coaches and coordinators of the child's school can see this information. Parents never see other children. Coaches' mentorship notes (discussion, scripture and prayer points, welfare observations) are kept for coaches and coordinators and are never shown to other parents.</p>
      <h2>Accounts</h2>
      <p>For parents, coaches, headmasters and coordinators we keep name, email, phone, country, password (stored only as a secure hash) and which schools they work with. We use the email and phone to stop duplicate accounts and to link parents to their children.</p>
      <h2>Payments</h2>
      <p>When you pay with M-PESA, your phone number and the amount are sent to Safaricom to send the PIN prompt. We store the M-PESA receipt number and the result. We never see or store your M-PESA PIN.</p>
      <h2>Who we share with</h2>
      <ul>
        <li>Safaricom (M-PESA), only to process a payment you start;</li>
        <li>Airtable, where your school keeps its registration forms;</li>
        <li>our hosting and database providers, who store the data for us.</li>
      </ul>
      <p>We do not sell data and do not show advertising. Data is not used for any purpose other than running the programme.</p>
      <h2>Security and storage</h2>
      <p>Data travels encrypted (HTTPS). Every request is checked on the server against the person's role, country and school. Coaches' phones keep a copy of their school's roster so the app works on the pitch without signal; signing out removes it.</p>
      <h2>How long we keep data</h2>
      <p>Player records are kept while the child is in the programme and for up to two years after, for safeguarding. Payment records are kept as long as the law requires for accounts.</p>
      <h2>Your choices</h2>
      <ul>
        <li>See and correct your details in Account.</li>
        <li>Delete your account at any time: Account → Delete my account. This removes your sign-in, your link to your children, and your notifications.</li>
        <li>Ask your school's coordinator to remove your child's record, or write to us.</li>
      </ul>
      <h2>Contact</h2>
      <p>Questions or requests: speak to your school's coordinator, or email the Ambassadors Football team at the address on our registration forms.</p>
    </Doc>
  );
}

export function DeleteAccountInfoPage() {
  return (
    <Doc title="Delete your account">
      <p>You can delete your Ambassadors Football account yourself, at any time.</p>
      <h2>In the app</h2>
      <ul>
        <li>Sign in and open <strong>Account</strong>.</li>
        <li>Choose <strong>Delete my account</strong> and enter your password to confirm.</li>
      </ul>
      <h2>What is deleted</h2>
      <p>Your sign-in, profile, phone and email, your links to your children, your notifications, your availability answers and any permissions. This cannot be undone.</p>
      <h2>What is kept</h2>
      <p>Payment records are kept for the organisation's accounts as the law requires, with your phone number removed. Your child's player record belongs to the school's programme; ask the coordinator if you also want it removed.</p>
      <h2>Can't sign in?</h2>
      <p>Ask your school's coordinator to delete the account for you, or email the Ambassadors Football team from the email address on the account.</p>
    </Doc>
  );
}
