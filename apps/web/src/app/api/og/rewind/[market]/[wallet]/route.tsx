import { ImageResponse } from "next/og";
import { rewindResult } from "@/lib/server/rewind";
import { ogFonts } from "@/lib/server/og-fonts";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ market: string; wallet: string }> }) {
  const { market, wallet } = await params;
  const origin = new URL(req.url).origin;
  const [r, fonts] = await Promise.all([rewindResult(market, wallet).catch(() => null), ogFonts()]);
  const pnl = r?.pnlUsdc ?? null;
  const up = (pnl ?? 0) >= 0;
  const font = fonts.length ? "Saira" : "sans-serif";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "linear-gradient(135deg,#0b0915 0%,#1a1033 60%,#2a0f45 100%)", color: "#f1eefb", fontFamily: font, padding: 64 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 30 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${origin}/brand/icon-192.png`} width={56} height={56} alt="" />
            <div style={{ display: "flex", fontWeight: 800, fontStyle: "italic", fontSize: 36 }}>Vantline</div>
          </div>
          <div style={{ display: "flex", color: "#9a93b5", fontWeight: 700 }}>{r?.name.replace("Vantline ", "") ?? "Rewind"}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 700, color: "#c4b0ff" }}>{pnl === null ? "A real NBA finish, teams hidden." : `I traded a hidden NBA finish and ${up ? "made" : "lost"}`}</div>
          <div style={{ display: "flex", fontSize: pnl === null ? 96 : 180, fontWeight: 800, fontStyle: "italic", lineHeight: 1.05, color: pnl === null ? "#f1eefb" : up ? "#2ee59d" : "#ff5c7a" }}>
            {pnl === null ? "Can you call it?" : `${up ? "+" : ""}$${Math.abs(pnl).toFixed(2)}`}
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 28, fontWeight: 700, color: "#9a93b5" }}>
          <div style={{ display: "flex" }}>Five minutes, live market, settled on Solana</div>
          <div style={{ display: "flex" }}>Devnet, test money</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, fonts: fonts as any },
  );
}
