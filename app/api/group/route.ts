import { NextResponse } from "next/server";
import { groupPhotos } from "@/lib/grouping";
import { readPhoto, type Photo } from "@/lib/photos";

export const maxDuration = 300;

// Body: { photos: Photo[] } (saved preview images) or { thumbs: base64[] }.
export async function POST(req: Request) {
  const body = (await req.json()) as { photos?: Photo[]; thumbs?: string[] };
  try {
    let thumbs = body.thumbs;
    if (body.photos) {
      thumbs = [];
      const list = body.photos;
      // Read a few at a time from storage.
      for (let i = 0; i < list.length; i += 10) {
        const chunk = await Promise.all(list.slice(i, i + 10).map(async (p) => (await readPhoto(p)).toString("base64")));
        thumbs.push(...chunk);
      }
    }
    if (!Array.isArray(thumbs) || thumbs.length < 2) return NextResponse.json({ error: "Add at least two photos." }, { status: 400 });
    if (thumbs.length > 300) return NextResponse.json({ error: "Use 300 photos or fewer per batch." }, { status: 400 });
    return NextResponse.json(await groupPhotos(thumbs));
  } catch (e) {
    return NextResponse.json({ error: `Sorting step: ${(e as Error).message}` }, { status: 500 });
  }
}
