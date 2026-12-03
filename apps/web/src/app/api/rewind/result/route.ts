import { NextResponse } from "next/server";
import { rewindResult } from "@/lib/server/rewind";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  try {
    return NextResponse.json(await rewindResult(q.get("market") ?? "", q.get("wallet") ?? ""));
  } catch {
    return NextResponse.json({ error: "result not available yet" }, { status: 404 });
  }
}
