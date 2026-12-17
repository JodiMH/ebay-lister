import { NextResponse } from "next/server";
import { groupPhotos } from "@/lib/grouping";

export const maxDuration = 300;

export async function POST(req: Request) {
  const { thumbs } = (await req.json()) as { thumbs: string[] };
  if (!Array.isArray(thumbs) || thumbs.length < 2) return NextResponse.json({ error: "Add at least two photos." }, { status: 400 });
  if (thumbs.length > 200) return NextResponse.json({ error: "Use 200 photos or fewer per batch." }, { status: 400 });
  try {
    return NextResponse.json(await groupPhotos(thumbs));
  } catch (e) {
    return NextResponse.json({ error: `Sorting step: ${(e as Error).message}` }, { status: 500 });
  }
}
