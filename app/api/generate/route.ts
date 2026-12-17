import { NextResponse } from "next/server";
import { generateListing } from "@/lib/claude";
import type { Photo } from "@/lib/photos";

export const maxDuration = 300;

export async function POST(req: Request) {
  const { photos, notes } = (await req.json()) as { photos: Photo[]; notes?: string };
  if (!Array.isArray(photos) || photos.length === 0) {
    return NextResponse.json({ error: "Add at least one photo." }, { status: 400 });
  }
  if (photos.length > 12) {
    return NextResponse.json({ error: "Use 12 photos or fewer." }, { status: 400 });
  }
  try {
    const result = await generateListing(photos, notes ?? "");
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: `Claude step: ${(e as Error).message}` }, { status: 500 });
  }
}
