// Your default listing settings (policies, location, offer rules), kept in Vercel Blob
// so they're the same on every device.
import { get, put } from "@vercel/blob";
import { blobConfigured, blobToken } from "./blob-token";

const PATH = "settings/prefs.json";

export async function loadPrefs(): Promise<Record<string, string> | null> {
  if (!blobConfigured()) return null;
  for (const access of ["private", "public"] as const) {
    try {
      const r = await get(PATH, { access, useCache: false, token: blobToken() });
      if (r && r.statusCode === 200) return JSON.parse(await new Response(r.stream).text());
    } catch {
      // try the other access type
    }
  }
  return null;
}

export async function savePrefs(prefs: Record<string, string>) {
  const body = JSON.stringify(prefs);
  const opts = { contentType: "application/json", addRandomSuffix: false, allowOverwrite: true, token: blobToken() } as const;
  try {
    await put(PATH, body, { ...opts, access: "private" });
  } catch {
    await put(PATH, body, { ...opts, access: "public", cacheControlMaxAge: 60 });
  }
}
