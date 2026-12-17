import { NextResponse } from "next/server";
import { ebay } from "@/lib/ebay";
import { moveToClassic, publishSaved } from "@/lib/publish";
import { deleteSaved, getSaved, listSaved } from "@/lib/saved-store";
import { checkSchedule, itemUrl } from "@/lib/trading";

export const maxDuration = 120;

type Row = {
  kind: "saved" | "appManaged";
  sku: string;
  offerId?: string;
  title: string;
  image?: string;
  price?: string;
  live?: boolean;
  listingId?: string;
};

// Saved-for-later listings, plus any older app-managed eBay listings (which can't be edited in Seller Hub).
export async function GET() {
  try {
    const rows: Row[] = (await listSaved()).map((l) => ({
      kind: "saved",
      sku: l.sku,
      title: l.title,
      price: l.price.toFixed(2),
      image: l.photos.find((p) => p.access === "public")?.url,
    }));
    // Older app-managed listings. If eBay can't be reached, still show the saved ones.
    let ebayNote: string | undefined;
    try {
      for (let offset = 0; offset < 1000; offset += 100) {
        const inv = await ebay(
          `/sell/inventory/v1/inventory_item?limit=100&offset=${offset}`,
        );
        const items = (inv.inventoryItems ?? []) as any[];
        await Promise.all(
          items.map(async (it) => {
            const o = await ebay(
              `/sell/inventory/v1/offer?sku=${encodeURIComponent(it.sku)}`,
            ).catch(() => ({ offers: [] }));
            for (const offer of o.offers ?? []) {
              rows.push({
                kind: "appManaged",
                sku: it.sku,
                offerId: offer.offerId,
                title: it.product?.title ?? it.sku,
                image: it.product?.imageUrls?.[0],
                price: offer.pricingSummary?.price?.value,
                live: offer.status === "PUBLISHED",
                listingId: offer.listing?.listingId,
              });
            }
          }),
        );
        if (items.length < 100) break;
      }
    } catch (e) {
      ebayNote = `Couldn't load older eBay listings: ${(e as Error).message}`;
    }
    return NextResponse.json({ items: rows, ebayNote });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

// { action: "publish" | "schedule" | "remove" | "move", kind, sku, offerId, scheduleAt }
export async function POST(req: Request) {
  const { action, kind, sku, offerId, scheduleAt } = (await req.json()) as {
    action: string;
    kind: Row["kind"];
    sku: string;
    offerId?: string;
    scheduleAt?: string;
  };
  try {
    if (kind === "saved") {
      if (action === "remove") {
        await deleteSaved(sku);
        return NextResponse.json({ ok: true });
      }
      if (action === "publish" || action === "schedule") {
        const l = await getSaved(sku);
        if (!l) throw new Error("That saved listing wasn't found.");
        const id = await publishSaved(
          l,
          action === "schedule" ? checkSchedule(scheduleAt) : null,
        );
        return NextResponse.json({ url: itemUrl(id) });
      }
    }
    if (kind === "appManaged" && offerId) {
      if (action === "publish" || action === "move") {
        // Either way, it goes live as a normal listing you can edit in Seller Hub.
        const id = await moveToClassic(offerId);
        return NextResponse.json({ url: itemUrl(id) });
      }
      if (action === "remove") {
        await ebay(`/sell/inventory/v1/offer/${offerId}`, { method: "DELETE" });
        await ebay(
          `/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`,
          { method: "DELETE" },
        );
        return NextResponse.json({ ok: true });
      }
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
