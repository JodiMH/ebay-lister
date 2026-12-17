// Keeps the eBay refresh token in Vercel Blob so nobody has to copy it by hand.
// The token is encrypted (AES-256-GCM, key derived from the eBay Cert ID and APP_PASSWORD)
// and stored as a private blob when the store allows it.
import { get, put } from "@vercel/blob";
import { blobConfigured, blobToken } from "./blob-token";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

const PATH = "ebay/connection.json";

function key() {
  const secret = (process.env.EBAY_CLIENT_SECRET ?? "").trim() + "|" + (process.env.APP_PASSWORD ?? "");
  return createHash("sha256").update(secret).digest();
}

function encrypt(text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return { iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") };
}

function decrypt(box: { iv: string; tag: string; data: string }) {
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(box.iv, "base64"));
  d.setAuthTag(Buffer.from(box.tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(box.data, "base64")), d.final()]).toString("utf8");
}

export async function saveRefreshToken(token: string, expiresInSec?: number) {
  const body = JSON.stringify({ savedAt: new Date().toISOString(), expiresInSec, box: encrypt(token) });
  const opts = { contentType: "application/json", addRandomSuffix: false, allowOverwrite: true } as const;
  try {
    await put(PATH, body, { ...opts, access: "private", token: blobToken() });
  } catch {
    // Store only supports public blobs; the content is encrypted either way.
    await put(PATH, body, { ...opts, access: "public", cacheControlMaxAge: 60, token: blobToken() });
  }
}

export async function loadRefreshToken(): Promise<{ token: string; savedAt: string } | null> {
  if (!blobConfigured()) return null;
  for (const access of ["private", "public"] as const) {
    try {
      const r = await get(PATH, { access, useCache: false, token: blobToken() });
      if (!r || r.statusCode !== 200) continue;
      const json = JSON.parse(await new Response(r.stream).text());
      return { token: decrypt(json.box), savedAt: json.savedAt };
    } catch {
      // try the other access type
    }
  }
  return null;
}
