import { NextResponse } from "next/server";
import { savePhoto } from "@/lib/photos";
import { blobConfigured } from "@/lib/blob-token";

// Receives one shrunk JPEG from the browser and stores it in Vercel Blob.
export async function POST(req: Request) {
  if (!blobConfigured()) {
    return NextResponse.json(
      { error: "No Blob store is connected. In Vercel: Storage > your Blob store > Connect Project, then redeploy." },
      { status: 500 },
    );
  }
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength > 4 * 1024 * 1024) return NextResponse.json({ error: "Photo is too large after resizing." }, { status: 400 });
  try {
    const params = new URL(req.url).searchParams;
    const name = params.get("name") ?? "photo";
    return NextResponse.json(await savePhoto(name, bytes, params.get("kind") === "thumb" ? "thumbs" : "photos"));
  } catch (e) {
    return NextResponse.json({ error: `Photo upload step: ${(e as Error).message}` }, { status: 500 });
  }
}
