import { NextResponse } from "next/server";
import { fillAspects, type AspectInfo } from "@/lib/aspects";
import type { Photo } from "@/lib/photos";

export const maxDuration = 120;

// Body: { photos, context, aspects }. Returns { values: { [aspect name]: value } }.
export async function POST(req: Request) {
  const { photos, context, aspects } = (await req.json()) as { photos: Photo[]; context: string; aspects: AspectInfo[] };
  try {
    return NextResponse.json({ values: await fillAspects(photos ?? [], context ?? "", aspects ?? []) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
