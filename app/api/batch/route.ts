import { get, put } from "@vercel/blob";
import { NextResponse } from "next/server";
import { blobToken } from "@/lib/blob-token";

// The current batch, stored in Vercel Blob so the phone and the desktop share it.
const PATH = "batch/current.json";

async function read(): Promise<{ batch: unknown; updatedAt: string } | null> {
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

export async function GET() {
  const saved = await read();
  return NextResponse.json(saved ?? { batch: { photos: [], items: [] }, updatedAt: "" });
}

// Body: { batch, baseUpdatedAt }. If someone else saved since baseUpdatedAt, returns 409 with theirs to merge.
export async function PUT(req: Request) {
  const { batch, baseUpdatedAt } = (await req.json()) as { batch: unknown; baseUpdatedAt: string };
  const current = await read();
  if (current && current.updatedAt && current.updatedAt !== baseUpdatedAt) {
    return NextResponse.json({ conflict: true, ...current }, { status: 409 });
  }
  const updatedAt = new Date().toISOString();
  const body = JSON.stringify({ batch, updatedAt });
  const opts = { contentType: "application/json", addRandomSuffix: false, allowOverwrite: true, token: blobToken() } as const;
  try {
    try {
      await put(PATH, body, { ...opts, access: "private" });
    } catch {
      await put(PATH, body, { ...opts, access: "public", cacheControlMaxAge: 60 });
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
  return NextResponse.json({ updatedAt });
}
