"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./Header";

export const FOOTER_LINKS: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: "Product",
    links: [
      { href: "/markets", label: "Markets" },
      { href: "/rewind", label: "Rewind" },
      { href: "/scores", label: "Live scores" },
      { href: "/bets", label: "My bets" },
      { href: "/liquidity", label: "Provide liquidity" },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/how-it-works", label: "How it works" },
      { href: "/faq", label: "FAQ" },
      { href: "/stats", label: "On-chain stats" },
      { href: "/developers", label: "Embed & developers" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/terms", label: "Terms" },
      { href: "/responsible-play", label: "Responsible play" },
      { href: "https://github.com/angelraph/vantline", label: "GitHub" },
    ],
  },
];

export function Footer() {
  const path = usePathname() ?? "/";
  if (path.startsWith("/embed/")) return null;
  return (
    <footer className="mt-20 border-t border-line bg-bg-2 pb-24 lg:pb-0">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <Logo size={34} />
          <p className="mt-4 max-w-xs text-[13px] leading-relaxed text-muted">
            Live markets on every game. Prices move with every score, and every score is written to Solana.
          </p>
          <p className="mt-4 text-[12px] text-dim">Built on the Paradigm pm-AMM. Devnet uses test USDC with no value.</p>
        </div>
        {FOOTER_LINKS.map((c) => (
          <div key={c.title}>
            <h4 className="text-[12px] font-bold uppercase tracking-[0.14em] text-dim">{c.title}</h4>
            <ul className="mt-4 space-y-2.5 text-[14px]">
              {c.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-muted transition hover:text-text">{l.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-[12px] text-dim sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>© {new Date().getFullYear()} Vantline. Scores from public feeds, verified on-chain.</span>
          <span>18+ only. Prediction markets may be restricted in your region.</span>
        </div>
      </div>
    </footer>
  );
}
