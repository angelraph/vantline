import { ImageResponse } from "next/og";
import { findGame } from "@/lib/server/data";
import { ogFonts } from "@/lib/server/og-fonts";
import type { Cluster } from "@vantline/config";

export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cluster = (new URL(req.url).searchParams.get("cluster") === "mainnet" ? "mainnet" : "devnet") as Cluster;
  const [g, fonts] = await Promise.all([findGame(cluster, id).catch(() => null), ogFonts()]);
  const p = g ? (g.market && !g.market.resolved ? g.market.priceBps : g.fairBps) : 5000;
  const live = g?.status === "live";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "linear-gradient(135deg,#0b0915 0%,#1a1033 60%,#2a0f45 100%)", color: "#f1eefb", fontFamily: fonts.length ? "Saira" : "sans-serif", padding: 56 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 28 }}>
          <div style={{ display: "flex", fontWeight: 800, fontStyle: "italic" }}>VANTLINE</div>
          <div style={{ display: "flex", color: live ? "#ff3b5c" : "#9a93b5", fontWeight: 700 }}>{live ? `● LIVE ${g?.clock ?? ""}` : (g?.detail ?? g?.clock ?? "")}</div>
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "space-between", marginTop: 20 }}>
          {(["away", "home"] as const).map((s) => (
            <div key={s} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 380 }}>
              {g && (s === "home" ? g.homeLogo : g.awayLogo) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={(s === "home" ? g.homeLogo : g.awayLogo)!} width={150} height={150} alt="" />
              ) : (
                <div style={{ width: 150, height: 150, borderRadius: 75, background: "#342b55", display: "flex" }} />
              )}
              <div style={{ display: "flex", fontSize: 44, fontWeight: 800, marginTop: 16 }}>{g ? (s === "home" ? g.homeName : g.awayName) : "—"}</div>
              <div style={{ display: "flex", fontSize: 64, fontWeight: 900, color: s === "home" ? (g?.homeColor ?? "#8b5cf6") : (g?.awayColor ?? "#c84cf0") }}>{Math.round((s === "home" ? p : 10_000 - p) / 100)}%</div>
            </div>
          ))}
        </div>
        {g && g.status !== "scheduled" && (
          <div style={{ display: "flex", justifyContent: "center", fontSize: 54, fontWeight: 900, marginTop: -40 }}>{`${g.awayScore} - ${g.homeScore}`}</div>
        )}
        <div style={{ display: "flex", justifyContent: "center", fontSize: 24, color: "#9a93b5", marginTop: 16 }}>Live market · every score recorded on Solana</div>
      </div>
    ),
    { width: 1200, height: 630, fonts: fonts as any },
  );
}
