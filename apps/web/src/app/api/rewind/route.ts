import { NextResponse } from "next/server";
import { rewindView } from "@/lib/server/rewind";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await rewindView(), { headers: { "cache-control": "no-store" } });
  } catch (e: any) {
    console.error("rewind:", String(e?.message ?? e).split("\n")[0]);
    return NextResponse.json({ error: "Rewind is not answering right now" }, { status: 502 });
  }
}
