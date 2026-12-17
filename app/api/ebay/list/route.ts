import { NextResponse } from "next/server";
import { publishSaved } from "@/lib/publish";
import { saveListing, type SavedListing } from "@/lib/saved-store";
import { itemUrl } from "@/lib/trading";

export const maxDuration = 120;

type Body = SavedListing & { publish: boolean };

// publish=false: keeps the listing in the app's "Saved for later" list.
// publish=true: lists it on eBay as a normal listing you can revise in Seller Hub.
export async function POST(req: Request) {
  const b = (await req.json()) as Body;
  if (b.title.length > 80) return NextResponse.json({ error: "Title is over 80 characters." }, { status: 400 });
  try {
    if (!b.publish) {
      await saveListing(b);
      return NextResponse.json({ status: "saved" });
    }
    const listingId = await publishSaved(b);
    return NextResponse.json({ status: "published", listingId, url: itemUrl(listingId) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

