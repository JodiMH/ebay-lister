import { NextResponse } from "next/server";
import { loadPrefs, savePrefs } from "@/lib/prefs-store";

const KEYS = ["fulfillment", "payment", "returns", "location", "autoAcceptPct", "autoDeclinePct"];

export async function GET() {
  return NextResponse.json({ prefs: await loadPrefs().catch(() => null) });
}

export async function POST(req: Request) {
  const body = (await req.json()) as Record<string, unknown>;
  const prefs = Object.fromEntries(KEYS.map((k) => [k, String(body[k] ?? "")]));
  try {
    await savePrefs(prefs);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
