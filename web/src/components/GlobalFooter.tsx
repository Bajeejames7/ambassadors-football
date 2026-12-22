/**
 * "Powered by HAZINA TECHNOLOGIES" banner on every shell: glowing H mark, circuit
 * traces and angled light panels, fading out at the edges into the app background.
 * Drawn in SVG/CSS (no image) so it stays sharp at every size.
 */
export function GlobalFooter({ tone = "dark", className = "" }: { tone?: "dark" | "light"; className?: string }) {
  const isDark = tone === "dark";
  return (
    <footer className={`w-full ${className}`} aria-label="Powered by Hazina Technologies">
      <div
        className="@container relative isolate overflow-hidden py-6 sm:py-8"
        style={{
          // Blend into whatever is behind: soft fade on all four edges.
          maskImage:
            "linear-gradient(to right, transparent, #000 10%, #000 90%, transparent), linear-gradient(to bottom, transparent, #000 22%, #000 78%, transparent)",
          maskComposite: "intersect",
          WebkitMaskImage:
            "linear-gradient(to right, transparent, #000 10%, #000 90%, transparent), linear-gradient(to bottom, transparent, #000 22%, #000 78%, transparent)",
          WebkitMaskComposite: "source-in",
        }}
      >
        {/* Deep blue band with a centre glow */}
        <div
          aria-hidden
          className="absolute inset-0 -z-10"
          style={{
            // On dark screens the band is see-through so the page photo shows; on light ones it is solid navy.
            background: isDark
              ? "radial-gradient(60% 90% at 50% 50%, rgb(37 99 235 / 0.28), transparent 70%), linear-gradient(180deg, rgb(8 22 52 / 0.55), rgb(10 30 72 / 0.85) 50%, rgb(8 22 52 / 0.55))"
              : "radial-gradient(60% 90% at 50% 50%, rgb(37 99 235 / 0.35), transparent 70%), linear-gradient(180deg, #0a1a3f, #0d2559 50%, #0a1a3f)",
          }}
        />
        {/* Glowing rails top and bottom */}
        <div aria-hidden className="absolute inset-x-0 top-3 -z-10 h-px bg-gradient-to-r from-transparent via-sky-400 to-transparent shadow-[0_0_12px_2px_rgb(56_189_248_/_0.55)]" />
        <div aria-hidden className="absolute inset-x-0 bottom-3 -z-10 h-px bg-gradient-to-r from-transparent via-sky-400 to-transparent shadow-[0_0_12px_2px_rgb(56_189_248_/_0.55)]" />

        {/* Angled light panels in the corners */}
        <Panel className="left-0 top-3" clip="polygon(0 0, 100% 0, 78% 100%, 0 100%)" />
        <Panel className="right-0 top-3" clip="polygon(0 0, 100% 0, 100% 100%, 22% 100%)" />
        <Panel className="bottom-3 left-0" clip="polygon(0 0, 78% 0, 100% 100%, 0 100%)" flip />
        <Panel className="bottom-3 right-0" clip="polygon(22% 0, 100% 0, 100% 100%, 0 100%)" flip />
        <Stripes className="left-[16%] top-5 hidden @3xl:flex" />
        <Stripes className="bottom-5 right-[16%] hidden @3xl:flex" />

        {/* Circuit traces left and right */}
        <Circuit className="left-0" />
        <Circuit className="right-0 -scale-x-100" />

        {/* The mark */}
        <div className="relative flex items-center justify-center gap-3 px-4 sm:gap-5">
          <HazinaMark className="h-14 w-14 shrink-0 sm:h-20 sm:w-20" />
          <div className="min-w-0 text-left leading-none">
            <p className="text-[11px] font-extrabold tracking-[0.22em] text-white sm:text-sm">POWERED BY</p>
            <p
              className="mt-1 text-[2.1rem] font-black tracking-tight sm:text-5xl"
              style={{
                background: "linear-gradient(180deg, #7dd3fc 0%, #38bdf8 40%, #2563eb 100%)",
                WebkitBackgroundClip: "text",
                backgroundClip: "text",
                color: "transparent",
                filter: "drop-shadow(0 0 10px rgb(56 189 248 / 0.45))",
              }}
            >
              HAZINA
            </p>
            <p
              className="mt-0.5 text-[0.95rem] font-black tracking-[0.06em] sm:text-2xl"
              style={{
                background: "linear-gradient(180deg, #60a5fa, #1d4ed8)",
                WebkitBackgroundClip: "text",
                backgroundClip: "text",
                color: "transparent",
                filter: "drop-shadow(0 0 8px rgb(59 130 246 / 0.4))",
              }}
            >
              TECHNOLOGIES
            </p>
          </div>
        </div>
        <div className="relative mt-3 flex justify-center px-4 sm:mt-4">
          <span className="inline-flex items-center gap-2 rounded-full border border-sky-400/70 bg-[#0b1d45]/80 px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-white shadow-[0_0_14px_rgb(56_189_248_/_0.35),inset_0_0_10px_rgb(56_189_248_/_0.15)] sm:px-5 sm:text-xs">
            <span className="h-2 w-2 rounded-full bg-cyan-300 shadow-[0_0_8px_2px_rgb(103_232_249_/_0.8)]" aria-hidden />
            Official technology partner
          </span>
        </div>
      </div>
      <p className={`pb-3 text-center text-xs ${isDark ? "text-white/55" : "text-navy/60"}`}>© {new Date().getFullYear()} Hazina Technologies</p>
    </footer>
  );
}

function Panel({ className, clip, flip = false }: { className: string; clip: string; flip?: boolean }) {
  return (
    <div
      aria-hidden
      className={`absolute -z-10 h-[38%] w-[26%] ${className}`}
      style={{
        clipPath: clip,
        background: flip
          ? "linear-gradient(0deg, rgb(37 99 235 / 0.45), rgb(30 64 175 / 0.12))"
          : "linear-gradient(180deg, rgb(37 99 235 / 0.45), rgb(30 64 175 / 0.12))",
        boxShadow: "inset 0 0 0 1px rgb(96 165 250 / 0.25)",
      }}
    />
  );
}

function Stripes({ className }: { className: string }) {
  return (
    <div aria-hidden className={`absolute -z-10 gap-1 ${className}`}>
      {[0.25, 0.4, 0.6, 1].map((o) => (
        <span key={o} className="h-2.5 w-4 -skew-x-[35deg] bg-cyan-300" style={{ opacity: o, boxShadow: o === 1 ? "0 0 8px rgb(103 232 249 / 0.8)" : undefined }} />
      ))}
    </div>
  );
}

function Circuit({ className }: { className: string }) {
  const traces = [
    "M0 30 H70 L95 12 H150",
    "M0 50 H90 L110 38 H170",
    "M0 66 H120 L150 58 H205",
    "M0 82 H80 L105 96 H160",
    "M0 100 H60 L85 112 H130",
  ];
  const ends: [number, number, boolean][] = [
    [150, 12, false],
    [170, 38, true],
    [205, 58, true],
    [160, 96, false],
    [130, 112, true],
  ];
  return (
    <svg
      aria-hidden
      viewBox="0 0 220 124"
      preserveAspectRatio="xMinYMid meet"
      className={`absolute top-1/2 -z-10 hidden h-[75%] w-[24%] -translate-y-1/2 @3xl:block ${className}`}
      style={{ filter: "drop-shadow(0 0 3px rgb(56 189 248 / 0.7))" }}
    >
      <g fill="none" stroke="rgb(56 189 248 / 0.55)" strokeWidth="1.4">
        {traces.map((d) => <path key={d} d={d} />)}
      </g>
      {ends.map(([x, y, solid]) =>
        solid ? (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="3.2" fill="#67e8f9" />
        ) : (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="3.2" fill="#0b1d45" stroke="#38bdf8" strokeWidth="1.4" />
        ),
      )}
    </svg>
  );
}

/** The Hazina "H" in a split ring. */
function HazinaMark({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden style={{ filter: "drop-shadow(0 0 8px rgb(56 189 248 / 0.65))" }}>
      <defs>
        <linearGradient id="hz-ring" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7dd3fc" />
          <stop offset="1" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      <path d="M44 6 A44 44 0 0 0 44 94" fill="none" stroke="url(#hz-ring)" strokeWidth="6" strokeLinecap="round" />
      <path d="M56 6 A44 44 0 0 1 56 94" fill="none" stroke="url(#hz-ring)" strokeWidth="6" strokeLinecap="round" />
      <path
        d="M29 25 L42 18 V42 H58 V18 L71 25 V75 L58 82 V58 H42 V82 L29 75 Z"
        fill="rgb(30 64 175 / 0.35)"
        stroke="url(#hz-ring)"
        strokeWidth="4"
        strokeLinejoin="round"
      />
    </svg>
  );
}
