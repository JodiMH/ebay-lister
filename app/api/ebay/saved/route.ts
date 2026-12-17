import { NextResponse } from "next/server";
import { ebay } from "@/lib/ebay";

export const maxDuration = 60;

// Lists listings saved through the app but not yet published (eBay "unpublished offers").
export async function GET() {
  try {
    const out: unknown[] = [];
    for (let offset = 0; offset < 1000; offset += 100) {
      const inv = await ebay(`/sell/inventory/v1/inventory_item?limit=100&offset=${offset}`);
      const items = (inv.inventoryItems ?? []) as any[];
      await Promise.all(
        items.map(async (it) => {
          const o = await ebay(`/sell/inventory/v1/offer?sku=${encodeURIComponent(it.sku)}`).catch(() => ({ offers: [] }));
          for (const offer of o.offers ?? []) {
            if (offer.status !== "UNPUBLISHED") continue;
            out.push({
              sku: it.sku,
              offerId: offer.offerId,
              title: it.product?.title ?? it.sku,
              image: it.product?.imageUrls?.[0],
              price: offer.pricingSummary?.price?.value,
            });
          }
        }),
      );
      if (items.length < 100) break;
    }
    return NextResponse.json({ items: out });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

// { action: "publish" | "remove", offerId, sku }
export async function POST(req: Request) {
  const { action, offerId, sku } = (await req.json()) as { action: string; offerId: string; sku: string };
  try {
    if (action === "publish") {
      const pub = await ebay(`/sell/inventory/v1/offer/${offerId}/publish`, { method: "POST" });
      const host = process.env.EBAY_ENV?.trim() === "sandbox" ? "https://www.sandbox.ebay.com" : "https://www.ebay.com";
      return NextResponse.json({ url: `${host}/itm/${pub.listingId}` });
    }
    if (action === "remove") {
      await ebay(`/sell/inventory/v1/offer/${offerId}`, { method: "DELETE" });
      await ebay(`/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`, { method: "DELETE" });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
