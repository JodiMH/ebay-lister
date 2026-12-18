import { get, put } from "@vercel/blob";
import { NextResponse } from "next/server";
import { blobToken } from "@/lib/blob-token";

// The current batch, stored in Vercel Blob so the phone and the desktop share it.
const PATH = "batch/current.json";
// Remember which access type this store accepts, so each read/write is one storage operation, not two.
let access: "private" | "public" | null = null;

async function read(): Promise<{ batch: unknown; updatedAt: string } | null> {
  for (const a of access ? [access] : (["private", "public"] as const)) {
    try {
      const r = await get(PATH, { access: a, useCache: false, token: blobToken() });
      if (r && r.statusCode === 200) {
        access = a;
        return JSON.parse(await new Response(r.stream).text());
      }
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
    if (access === "public") await put(PATH, body, { ...opts, access: "public", cacheControlMaxAge: 60 });
    else {
      try {
        await put(PATH, body, { ...opts, access: "private" });
        access = "private";
      } catch (e) {
        if (/suspended|blocked/i.test((e as Error).message)) throw e;
        await put(PATH, body, { ...opts, access: "public", cacheControlMaxAge: 60 });
        access = "public";
      }
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
  return NextResponse.json({ updatedAt });
}
