import { NextResponse } from "next/server";
import { authorizeUrl } from "@/lib/ebay";

// /api/ebay/connect?check=1 shows what will be sent to eBay instead of redirecting.
export async function GET(req: Request) {
  try {
    const url = authorizeUrl("connect");
    if (new URL(req.url).searchParams.get("check")) {
      const p = new URL(url).searchParams;
      const ru = p.get("redirect_uri") ?? "";
      const id = p.get("client_id") ?? "";
      const lines = [
        `eBay sign-in host: ${new URL(url).host}`,
        `App ID: ${id}  (${id.includes("-PRD-") ? "production" : id.includes("-SBX-") ? "sandbox" : "unknown type"})`,
        `RuName: ${ru}`,
        `RuName looks ${/^https?:/i.test(ru) ? "WRONG: it is a web address, it must be the RuName code" : /\s/.test(ru) ? "WRONG: it contains spaces" : "OK in format"}`,
        `Scopes: ${(p.get("scope") ?? "").split(" ").join("\n        ")}`,
      ];
      return new NextResponse(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    return NextResponse.redirect(url);
  } catch (e) {
    return new NextResponse((e as Error).message, { status: 500 });
  }
}
