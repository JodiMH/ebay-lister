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
  const params = new URL(req.url).searchParams;
  const code = params.get("code");
  if (!code) {
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    const err = params.get("error") ?? "(none)";
    const desc = params.get("error_description") ?? "(none)";
    const keys = [...params.keys()].join(", ") || "(no parameters at all)";
    return page(`<h1>eBay did not approve access</h1>
<p>eBay sent you back without a sign-in code.</p>
<ul><li><b>error:</b> ${esc(err)}</li><li><b>error_description:</b> ${esc(desc)}</li><li><b>parameters received:</b> ${esc(keys)}</li></ul>
<p>If there are no parameters at all, this page was opened directly or reloaded. Start again from <a href="/api/ebay/connect">Connect eBay</a> and don't refresh this page.</p>`);
  }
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
