import type { ReactNode } from "react";

export function PageShell({ eyebrow, title, intro, children, wide }: { eyebrow?: string; title: ReactNode; intro?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`mx-auto px-4 pb-10 pt-10 sm:px-6 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
      <header className="relative">
        <div className="pointer-events-none absolute -top-24 left-0 h-64 w-72 sm:-left-20 sm:w-96 rounded-full bg-[radial-gradient(closest-side,rgba(139,92,246,.25),transparent)]" />
        {eyebrow && <p className="relative text-[12px] font-bold uppercase tracking-[0.18em] text-brand">{eyebrow}</p>}
        <h1 className="relative mt-2 font-display text-4xl font-extrabold italic leading-tight tracking-tight sm:text-5xl">{title}</h1>
        {intro && <p className="relative mt-4 max-w-2xl text-[17px] leading-relaxed text-muted">{intro}</p>}
      </header>
      <div className="mt-10">{children}</div>
    </div>
  );
}

export function Prose({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-4 text-[15px] leading-relaxed text-muted [&_a]:font-semibold [&_a]:text-[#c4b0ff] hover:[&_a]:underline [&_b]:text-text [&_code]:rounded [&_code]:bg-panel-2 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[13px] [&_code]:text-text [&_h2]:pt-6 [&_h2]:text-[22px] [&_h2]:font-bold [&_h2]:text-text [&_h3]:pt-2 [&_h3]:text-[17px] [&_h3]:font-bold [&_h3]:text-text [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1">
      {children}
    </div>
  );
}
