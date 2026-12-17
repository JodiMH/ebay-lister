import { NextResponse } from "next/server";
import { generateListing } from "@/lib/claude";
import type { Photo } from "@/lib/photos";

export const maxDuration = 300;

export async function POST(req: Request) {
  const { photos, notes } = (await req.json()) as { photos: Photo[]; notes?: string };
  if (!Array.isArray(photos) || photos.length === 0) {
    return NextResponse.json({ error: "Add at least one photo." }, { status: 400 });
  }
  // Claude looks at up to 12 photos: the first 11 (main photo first) plus the last one (the sticky note).
  // The listing itself can still use up to 24.
  const forClaude = photos.length > 12 ? [...photos.slice(0, 11), photos[photos.length - 1]] : photos;
  try {
    const result = await generateListing(forClaude, notes ?? "");
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: `Claude step: ${(e as Error).message}` }, { status: 500 });
  }
}
