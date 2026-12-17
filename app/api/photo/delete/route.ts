import { del } from "@vercel/blob";
import { NextResponse } from "next/server";
import { blobToken } from "@/lib/blob-token";

// Deletes stored photos (only files in this app's Vercel Blob store).
// Used after a listing is on eBay, which keeps its own copy of the photos.
export async function POST(req: Request) {
  const { urls } = (await req.json()) as { urls: string[] };
  const ours = (urls ?? []).filter((u) => {
    try {
      return new URL(u).hostname.endsWith(".blob.vercel-storage.com");
    } catch {
      return false;
    }
  });
  try {
    for (let i = 0; i < ours.length; i += 100) await del(ours.slice(i, i + 100), { token: blobToken() });
    return NextResponse.json({ deleted: ours.length });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
