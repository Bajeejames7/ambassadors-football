import { NavLink, Outlet, Link } from "react-router-dom";
import { Bell, CalendarDays, ClipboardCheck, ClipboardPen, CloudOff, Home, RefreshCw, ShieldCheck, UserRound } from "lucide-react";
import { asset } from "../lib/base";
import { useAuth } from "../lib/auth";
import { useOffline } from "../lib/offline";
import { useNotifications } from "../lib/queries";
import { Parent3D } from "./Parent3D";
import { Avatar } from "./Avatar";
import { InstallApp } from "./InstallApp";
import { GlobalFooter } from "./GlobalFooter";
import { useLocation } from "react-router-dom";
import type { CSSProperties } from "react";
import { cssPhoto, photoForPath } from "../lib/photos";
import { PreviewBanner } from "../pages/Portal";

function mobileNavFor(role: string, isSuper: boolean) {
  if (role === "parent") {
    return [
      { to: "/", label: "Home", icon: Home },
      { to: "/schedule", label: "Schedule", icon: CalendarDays },
      { to: "/register", label: "Register", icon: ClipboardPen },
      { to: "/notifications", label: "Alerts", icon: Bell },
      { to: "/account", label: "Account", icon: UserRound },
    ];
  }
  if (role === "headmaster") {
    return [
      { to: "/", label: "Home", icon: Home },
      { to: "/schedule", label: "Schedule", icon: CalendarDays },
      { to: "/notifications", label: "Alerts", icon: Bell },
      { to: "/account", label: "Account", icon: UserRound },
    ];
  }
  if (isSuper) {
    return [
      { to: "/", label: "Home", icon: Home },
      { to: "/field", label: "Field", icon: ClipboardCheck },
      { to: "/schedule", label: "Schedule", icon: CalendarDays },
      { to: "/notifications", label: "Alerts", icon: Bell },
      { to: "/creator", label: "Creator", icon: ShieldCheck },
    ];
  }
  return [
    { to: "/", label: "Home", icon: Home },
    { to: "/field", label: "Field", icon: ClipboardCheck },
    { to: "/schedule", label: "Schedule", icon: CalendarDays },
    { to: "/notifications", label: "Alerts", icon: Bell },
    { to: "/account", label: "Account", icon: UserRound },
  ];
}

function desktopNavFor(role: string, isSuper: boolean) {
  if (role === "parent" || role === "headmaster") return mobileNavFor(role, isSuper);
  return [
    { to: "/", label: "Home", icon: Home },
    { to: "/field", label: "Field", icon: ClipboardCheck },
    { to: "/schedule", label: "Schedule", icon: CalendarDays },
    { to: "/notifications", label: "Alerts", icon: Bell },
    ...(isSuper ? [{ to: "/creator", label: "Creator", icon: ShieldCheck }] : []),
    { to: "/account", label: "Account", icon: UserRound },
  ];
}

export function Layout() {
  const { me } = useAuth();
  const location = useLocation();
  const notes = useNotifications();
  const unread = (notes.data ?? []).filter?.((n: { readAt: string | null }) => !n.readAt).length ?? 0;
  const mobileItems = mobileNavFor(me!.role, me!.isSuperAdmin);
  const desktopItems = desktopNavFor(me!.role, me!.isSuperAdmin);
  const inAndroidApp = typeof navigator !== "undefined" && navigator.userAgent.includes("AmbassadorsFootballAndroid");

  return (
    <div className="min-h-[100dvh] w-full overflow-x-clip md:grid md:grid-cols-[240px_1fr]">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-[100dvh] flex-col bg-navy p-5 text-white md:flex">
        <Link to="/" className="flex items-center gap-3">
          <img src={asset("logo.jpg")} alt="" className="h-11 w-11 rounded-lg" />
          <span className="display text-[1.35rem] leading-[0.9]">Ambassadors<br />Football</span>
        </Link>
        <nav className="mt-8 grid gap-1" aria-label="Main">
          {desktopItems.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-semibold ${isActive ? "bg-white text-navy" : "text-white/80 hover:bg-white/10"}`}>
              <Icon className="h-5 w-5" aria-hidden /> {label}
              {label === "Alerts" && unread > 0 && <span className="ml-auto rounded-full bg-bad px-2 text-xs text-white">{unread}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto border-t border-white/15 pt-4">
          <p className="truncate text-sm font-semibold text-white">{me!.name}</p>
          {me!.positionTitle && <p className="truncate text-xs text-white/70">{me!.positionTitle}</p>}
          <p className="mt-2 text-xs text-white/50">Football. Faith. Future.</p>
        </div>
      </aside>

      <div className="min-w-0 max-w-full">
        {/* Full-page photo for this tab, behind everything, with a dark wash so cards stay easy to read. */}
        <div aria-hidden className="page-photo" style={{ "--photo": `var(--tab-photo, ${cssPhoto(photoForPath(location.pathname, me!.role))})` } as CSSProperties} />
        <PreviewBanner />
        {/* Mobile top bar */}
        <header className="sticky top-0 z-20 bg-navy text-white md:hidden" style={{ paddingTop: "env(safe-area-inset-top)" }}>
          <div className="flex h-14 items-center gap-3 px-4">
            <Link to="/" className="flex min-w-0 flex-1 items-center gap-2.5">
              <img src={asset("logo.jpg")} alt="Ambassadors Football" className="h-9 w-9 shrink-0 rounded-md" />
              <span className="display truncate text-lg">Ambassadors Football</span>
            </Link>
            <Link
              to="/account"
              aria-label="Account"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
            >
              <Avatar name={me!.name} src={me!.avatarUrl} size={36} />
            </Link>
          </div>
          <SyncBar />
        </header>
        <div className="hidden md:block"><SyncBar /></div>
        <main
          className="on-photo mx-auto flex min-h-[calc(100dvh-56px)] w-full max-w-3xl flex-col overflow-x-clip px-3.5 pt-5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-5 md:min-h-[100dvh] md:pb-6 md:pt-6"
          style={{ "--photo": cssPhoto(photoForPath(location.pathname, me!.role)) } as CSSProperties}
        >
          <div className="flex-1">
            {location.pathname === "/" && !inAndroidApp && <InstallApp variant="banner" />}
            {me!.role === "parent" ? <Parent3D><Outlet /></Parent3D> : <Outlet />}
          </div>
          <GlobalFooter tone="dark" className="mt-8" />
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 backdrop-blur md:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="grid" style={{ gridTemplateColumns: `repeat(${mobileItems.length}, minmax(0, 1fr))` }}>
          {mobileItems.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => `relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-semibold ${isActive ? "text-navy" : "text-slate"}`}>
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute top-0 h-[3px] w-8 rounded-b bg-brand" aria-hidden />}
                  <Icon className="h-[22px] w-[22px]" aria-hidden />
                  <span className="truncate">{label}</span>
                  {label === "Alerts" && unread > 0 && <span className="absolute right-[20%] top-1.5 h-2.5 w-2.5 rounded-full bg-bad" aria-label={`${unread} unread`} />}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

/** Offline / pending-sync strip under the top bar. */
function SyncBar() {
  const { online, pending, syncing, failed } = useOffline();
  if (online && pending.length === 0 && failed.length === 0) return null;
  const n = pending.length;
  const changes = n === 1 ? "1 change" : `${n} changes`;
  return (
    <Link to="/field/queue" role="status" className={`flex items-center justify-center gap-2 px-4 py-1.5 text-[13px] font-semibold ${online ? (failed.length && !n ? "bg-bad text-white" : "bg-brand text-white") : "bg-warn text-navy"}`}>
      {online ? <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} aria-hidden /> : <CloudOff className="h-3.5 w-3.5" aria-hidden />}
      {!online
        ? `Field mode: offline${n ? ` · ${changes} saved on this phone` : ""}`
        : n
          ? `Syncing ${changes}…`
          : `${failed.length} change${failed.length === 1 ? "" : "s"} could not be saved. Tap to see.`}
    </Link>
  );
}
