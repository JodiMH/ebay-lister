// Photo storage in Vercel Blob. Works with public stores (URLs go straight to Claude and eBay)
// and private stores (the app reads the bytes itself and hands them over).
import { get, put } from "@vercel/blob";
import { blobToken } from "./blob-token";

export type Photo = { url: string; access: "public" | "private" };

export async function savePhoto(name: string, bytes: ArrayBuffer, folder = "photos"): Promise<Photo> {
  const pathname = `${folder}/${Date.now()}-${name.replace(/[^a-z0-9-]/gi, "_").slice(0, 40)}.jpg`;
  const opts = { contentType: "image/jpeg", addRandomSuffix: true } as const;
  let publicError: unknown;
  try {
    const r = await put(pathname, bytes, { ...opts, access: "public", token: blobToken() });
    return { url: r.url, access: "public" };
  } catch (e) {
    publicError = e;
    if (/suspended|blocked/i.test((e as Error).message)) throw new Error(`Vercel Blob storage is paused: ${(e as Error).message}`);
  }
  try {
    const r = await put(pathname, bytes, { ...opts, access: "private", token: blobToken() });
    return { url: r.url, access: "private" };
  } catch (e) {
    throw new Error(`Photo upload failed. Public: ${(publicError as Error).message} Private: ${(e as Error).message}`);
  }
}

export async function readPhoto(p: Photo): Promise<Buffer> {
  if (p.access === "public") {
    const r = await fetch(p.url);
    if (!r.ok) throw new Error(`Could not read photo (${r.status})`);
    return Buffer.from(await r.arrayBuffer());
  }
  const r = await get(p.url, { access: "private", token: blobToken() });
  if (!r || r.statusCode !== 200) throw new Error("Could not read photo from storage");
  return Buffer.from(await new Response(r.stream).arrayBuffer());
}
