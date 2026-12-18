import { del, get, list } from "@vercel/blob";
import { NextResponse } from "next/server";
import { blobToken } from "@/lib/blob-token";
import { listSaved } from "@/lib/saved-store";

export const maxDuration = 120;

// Photos are "in use" if the current batch or a Saved for later listing points to them.
// Anything else in photos/ or thumbs/ older than 2 hours is left over (already on eBay, cleared, or abandoned).
async function scan() {
  const inUse = new Set<string>();
  for (const access of ["private", "public"] as const) {
    try {
      const r = await get("batch/current.json", { access, useCache: false, token: blobToken() });
      if (r && r.statusCode === 200) {
        const { batch } = JSON.parse(await new Response(r.stream).text());
        for (const p of batch?.photos ?? []) [p.url, p.thumbUrl].forEach((u: string | undefined) => u && inUse.add(u));
        break;
      }
    } catch {
      // try the other access type
    }
  }
  for (const s of await listSaved()) for (const p of s.photos ?? []) inUse.add(p.url);

  const cutoff = Date.now() - 2 * 3_600_000;
  let totalBytes = 0;
  let totalCount = 0;
  const unused: { url: string; size: number }[] = [];
  for (const prefix of ["photos/", "thumbs/"]) {
    let cursor: string | undefined;
    do {
      const r = await list({ prefix, cursor, limit: 1000, token: blobToken() });
      for (const b of r.blobs) {
        totalBytes += b.size;
        totalCount++;
        if (!inUse.has(b.url) && new Date(b.uploadedAt).getTime() < cutoff) unused.push({ url: b.url, size: b.size });
      }
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);
  }
  return { totalBytes, totalCount, unused };
}

export async function GET() {
  try {
    const s = await scan();
    return NextResponse.json({
      totalBytes: s.totalBytes,
      totalCount: s.totalCount,
      unusedBytes: s.unused.reduce((n, u) => n + u.size, 0),
      unusedCount: s.unused.length,
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

// Deletes the left-over photos.
export async function POST() {
  try {
    const { unused } = await scan();
    for (let i = 0; i < unused.length; i += 100) await del(unused.slice(i, i + 100).map((u) => u.url), { token: blobToken() });
    return NextResponse.json({ deletedCount: unused.length, deletedBytes: unused.reduce((n, u) => n + u.size, 0) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
