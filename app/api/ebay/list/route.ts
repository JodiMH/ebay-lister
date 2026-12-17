import { NextResponse } from "next/server";
import { publishSaved } from "@/lib/publish";
import { saveListing, type SavedListing } from "@/lib/saved-store";
import { checkSchedule, itemUrl } from "@/lib/trading";

export const maxDuration = 120;

type Body = SavedListing & { publish: boolean; scheduleAt?: string | null };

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
    const when = checkSchedule(b.scheduleAt);
    const listingId = await publishSaved(b, when);
    return NextResponse.json({ status: when ? "scheduled" : "published", listingId, url: itemUrl(listingId), scheduleAt: when });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

