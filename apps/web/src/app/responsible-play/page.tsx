import type { Metadata } from "next";
import { PageShell, Prose } from "@/components/PageShell";

export const metadata: Metadata = { title: "Responsible play", description: "Keep it fun. Tools and resources for trading responsibly." };

export default function ResponsiblePlay() {
  return (
    <PageShell eyebrow="Responsible play" title="Keep it fun" intro="Live markets move fast. A few habits help keep them a game and not a problem.">
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          ["Set a budget first", "Decide what you can afford to lose before the game starts, and stop when it's gone."],
          ["Practise on devnet", "Test money behaves exactly like the real thing. Learn how prices move before you use real USDC."],
          ["Don't chase", "A bad quarter is not a reason to double up. Cashing out early is always an option."],
          ["Take breaks", "Step away between games. The next slate will still be there tomorrow."],
        ].map(([t, b]) => (
          <div key={t} className="card p-5">
            <div className="text-[16px] font-bold">{t}</div>
            <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{b}</p>
          </div>
        ))}
      </div>
      <div className="mt-10">
        <Prose>
          <h2>Warning signs</h2>
          <ul>
            <li>Trading with money meant for bills, rent or food.</li>
            <li>Hiding how much you trade from people close to you.</li>
            <li>Feeling anxious or irritable when you aren&apos;t trading.</li>
            <li>Trying to win back losses straight away.</li>
          </ul>
          <h2>Get help</h2>
          <p>If trading has stopped being fun, talk to someone. These services are free and confidential.</p>
          <ul>
            <li>United States: National Problem Gambling Helpline, call or text <b>1-800-GAMBLER</b>.</li>
            <li>United Kingdom: <a href="https://www.gamcare.org.uk" target="_blank" rel="noreferrer">GamCare</a>, 0808 8020 133.</li>
            <li>Worldwide: <a href="https://www.gamblingtherapy.org" target="_blank" rel="noreferrer">Gambling Therapy</a> offers free online support in many languages.</li>
          </ul>
          <p>Vantline is for people aged 18 and over.</p>
        </Prose>
      </div>
    </PageShell>
  );
}
