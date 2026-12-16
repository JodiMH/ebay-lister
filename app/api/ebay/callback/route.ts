import { exchangeCode } from "@/lib/ebay";

const page = (body: string) =>
  new Response(
    `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>eBay connected</title>
<style>body{font-family:system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;line-height:1.5}
textarea{width:100%;height:120px;font-family:monospace}</style></head><body>${body}</body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );

// eBay sends you here after you approve access (set this URL as the RuName's "auth accepted URL").
export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("code");
  if (!code) return page("<h1>eBay did not approve access</h1><p>Go back and try Connect eBay again.</p>");
  try {
    const t = await exchangeCode(code);
    const days = Math.round((t.refresh_token_expires_in ?? 0) / 86400);
    return page(`<h1>eBay connected</h1>
<p>Last step: copy this token, add it in Vercel as the environment variable <b>EBAY_REFRESH_TOKEN</b>, then redeploy.
It lasts about ${days} days. Keep it private, it lets this app list on your eBay account.</p>
<textarea readonly onclick="this.select()">${t.refresh_token ?? ""}</textarea>
<p><a href="/">Back to the app</a></p>`);
  } catch (e) {
    return page(`<h1>Could not finish connecting</h1><p>${(e as Error).message}</p>`);
  }
}
