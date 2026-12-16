import { NextResponse } from "next/server";
import { generateListing } from "@/lib/claude";

export const maxDuration = 300;

export async function POST(req: Request) {
  const { imageUrls, notes } = (await req.json()) as { imageUrls: string[]; notes?: string };
  if (!Array.isArray(imageUrls) || imageUrls.length === 0) {
    return NextResponse.json({ error: "Add at least one photo." }, { status: 400 });
  }
  if (imageUrls.length > 12) {
    return NextResponse.json({ error: "Use 12 photos or fewer." }, { status: 400 });
  }
  try {
    const result = await generateListing(imageUrls, notes ?? "");
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
