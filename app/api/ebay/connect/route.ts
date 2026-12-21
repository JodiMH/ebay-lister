import { NextResponse } from "next/server";
import { authorizeUrl, currentRefreshToken } from "@/lib/ebay";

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
        ...secretHints(id),
        await tokenHint(),
        blobHint(),
        anthropicHint(),
        `Scopes: ${(p.get("scope") ?? "").split(" ").join("\n        ")}`,
      ];
      return new NextResponse(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    return NextResponse.redirect(url);
  } catch (e) {
    return new NextResponse((e as Error).message, { status: 500 });
  }
}

// Safe hints about EBAY_CLIENT_SECRET (never prints the value itself).
function secretHints(appId: string): string[] {
  const raw = process.env.EBAY_CLIENT_SECRET ?? "";
  const s = raw.trim();
  if (!s) return ["Cert ID (EBAY_CLIENT_SECRET): MISSING"];
  const problems: string[] = [];
  if (s === appId) problems.push("it is the same as the App ID; it must be the Cert ID");
  if (!s.startsWith("PRD-")) problems.push(s.startsWith("SBX-") ? "it is a sandbox Cert ID" : "it does not start with PRD-");
  if (/["'\s]/.test(s)) problems.push("it contains quotes or spaces");
  if (raw !== s) problems.push("had spaces at the ends (the app trims these)");
  return [
    `Cert ID (EBAY_CLIENT_SECRET): ${s.length} characters, starts with ${s.slice(0, 4)}, ends with ...${s.slice(-2)}`,
    `Cert ID looks ${problems.length ? "WRONG: " + problems.join("; ") : "OK in format (production Cert IDs are usually 36 characters)"}`,
  ];
}

async function tokenHint(): Promise<string> {
  const rt = await currentRefreshToken().catch(() => null);
  if (!rt) return "eBay connection: none saved yet";
  const t = rt.token;
  return `eBay connection: ${t.length} characters, starts ${t.slice(0, 6)}..., ends ...${t.slice(-3)} (from ${rt.source})`;
}

function blobHint(): string {
  const names = Object.keys(process.env).filter((k) => /BLOB/i.test(k) || k.endsWith("_READ_WRITE_TOKEN"));
  return `Photo storage settings found: ${names.length ? names.join(", ") : "none (connect a Blob store to this project and redeploy)"}`;
}

function anthropicHint(): string {
  const raw = process.env.ANTHROPIC_API_KEY ?? "";
  if (!raw) return "Anthropic key: MISSING";
  const k = raw.replace(/\s+/g, "");
  const issues = [
    !k.startsWith("sk-ant-") && "does not start with sk-ant-",
    /\s/.test(raw) && "contained spaces or line breaks (the app now removes them)",
  ].filter(Boolean);
  return `Anthropic key: ${k.length} characters, starts ${k.slice(0, 10)}..., ends ...${k.slice(-4)}${issues.length ? " WARNING: " + issues.join("; ") : " OK in format"}`;
}
