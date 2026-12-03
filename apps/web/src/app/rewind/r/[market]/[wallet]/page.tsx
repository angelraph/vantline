import type { Metadata } from "next";
import Link from "next/link";

type P = { params: Promise<{ market: string; wallet: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { market, wallet } = await params;
  const image = `/api/og/rewind/${market}/${wallet}`;
  const title = "Rewind result";
  return { title, openGraph: { title, images: [image] }, twitter: { card: "summary_large_image", images: [image] } };
}

export default async function SharedResult({ params }: P) {
  const { market, wallet } = await params;
  return (
    <div className="mx-auto max-w-3xl px-4 pb-10 pt-10 text-center sm:px-6">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/og/rewind/${market}/${wallet}`} alt="Rewind result card" className="w-full rounded-2xl border border-line-2" />
      <h1 className="mt-8 font-display text-3xl font-extrabold italic">Think you can do better?</h1>
      <p className="mt-2 text-muted">The end of a real NBA game, teams hidden, traded live in five minutes. Test money, nothing to install.</p>
      <Link href="/rewind" className="mt-6 inline-block rounded-xl bg-brand-grad px-7 py-3.5 font-bold text-white">Play a round</Link>
      <p className="mt-4 text-[12px]"><a className="text-dim underline" target="_blank" rel="noreferrer" href={`https://solscan.io/account/${market}?cluster=devnet`}>Check this round on Solana</a></p>
    </div>
  );
}
