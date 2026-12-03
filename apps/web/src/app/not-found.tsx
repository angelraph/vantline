import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-24 text-center">
      <div className="font-display text-8xl font-extrabold italic text-gradient">404</div>
      <h1 className="mt-4 text-2xl font-bold">Shot clock violation.</h1>
      <p className="mt-2 text-muted">This page doesn&apos;t exist, or the game has moved.</p>
      <div className="mt-8 flex gap-3">
        <Link href="/markets" className="rounded-xl bg-brand-grad px-5 py-3 text-[14px] font-bold text-white">Live markets</Link>
        <Link href="/" className="rounded-xl border border-line-2 px-5 py-3 text-[14px] font-bold">Home</Link>
      </div>
    </div>
  );
}
