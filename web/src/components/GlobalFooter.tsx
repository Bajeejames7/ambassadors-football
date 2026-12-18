export function GlobalFooter({ tone = "dark", className = "" }: { tone?: "dark" | "light"; className?: string }) {
  const isDark = tone === "dark";
  return (
    <footer
      className={`w-full border-t py-4 text-center text-xs sm:text-sm ${
        isDark ? "border-white/15 text-white/85" : "border-line text-navy/80"
      } ${className}`}
    >
      <p>
        Powered by{" "}
        <strong className={`font-bold tracking-wide ${isDark ? "text-white" : "text-navy"}`}>
          HAZINA TECHNOLOGIES
        </strong>
      </p>
    </footer>
  );
}
