"use client";
import Link from "next/link";
import { FOOTER_LINKS } from "@/components/Footer";
import { ClusterSwitch } from "@/components/Header";
import { useTrader } from "@/lib/trading";
import { useCluster } from "@/lib/cluster";

export default function More() {
  const t = useTrader();
  const { cfg } = useCluster();
  return (
    <div className="mx-auto max-w-xl px-4 pb-10 pt-6">
      <h1 className="font-display text-2xl font-bold italic">More</h1>
      <div className="card mt-5 space-y-4 p-4">
        <div className="flex items-center justify-between">
          <span className="text-[14px] font-semibold">Network</span>
          <ClusterSwitch />
        </div>
        {!cfg.realMoney && (
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-semibold">Wallet</span>
            <button onClick={() => t.setUseBurner(!t.useBurner)} className="rounded-lg border border-line px-3 py-1.5 text-[12px] font-semibold text-muted">
              {t.useBurner ? "Use my own wallet" : "Use test wallet"}
            </button>
          </div>
        )}
      </div>
      {FOOTER_LINKS.map((c) => (
        <div key={c.title} className="mt-6">
          <h2 className="px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-dim">{c.title}</h2>
          <div className="card mt-2 divide-y divide-line overflow-hidden">
            {c.links.map((l) => (
              <Link key={l.href} href={l.href} className="flex items-center justify-between px-4 py-3.5 text-[15px] font-semibold hover:bg-panel-2">
                {l.label} <span className="text-dim">›</span>
              </Link>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
