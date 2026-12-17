import { NextResponse } from "next/server";
import { ebay, ebayImageUrls, MARKETPLACE } from "@/lib/ebay";
import type { Photo } from "@/lib/photos";

type Body = {
  sku: string;
  title: string;
  descriptionHtml: string;
  aspects: Record<string, string[]>;
  condition: string;
  conditionDescription?: string;
  photos: Photo[];
  categoryId: string;
  price: number;
  fulfillmentPolicyId: string;
  paymentPolicyId: string;
  returnPolicyId: string;
  merchantLocationKey: string;
  publish: boolean;
  bestOffer?: boolean;
  offerId?: string;
};

// Creates (or updates) the inventory item and offer. With publish=true it goes live on eBay.
export const maxDuration = 120;

export async function POST(req: Request) {
  const b = (await req.json()) as Body;
  if (b.title.length > 80) return NextResponse.json({ error: "Title is over 80 characters." }, { status: 400 });
  try {
    const imageUrls = await ebayImageUrls(b.photos);
    await ebay(`/sell/inventory/v1/inventory_item/${encodeURIComponent(b.sku)}`, {
      method: "PUT",
      body: {
        availability: { shipToLocationAvailability: { quantity: 1 } },
        condition: b.condition,
        conditionDescription: b.conditionDescription || undefined,
        product: {
          title: b.title,
          description: b.descriptionHtml,
          aspects: b.aspects,
          imageUrls,
        },
      },
    });

    const offer = {
      sku: b.sku,
      marketplaceId: MARKETPLACE,
      format: "FIXED_PRICE",
      availableQuantity: 1,
      categoryId: b.categoryId,
      listingDescription: b.descriptionHtml,
      listingPolicies: {
        fulfillmentPolicyId: b.fulfillmentPolicyId,
        paymentPolicyId: b.paymentPolicyId,
        returnPolicyId: b.returnPolicyId,
        bestOfferTerms: { bestOfferEnabled: b.bestOffer !== false },
      },
      pricingSummary: { price: { value: b.price.toFixed(2), currency: "USD" } },
      merchantLocationKey: b.merchantLocationKey,
    };

    let offerId = b.offerId;
    if (offerId) {
      await ebay(`/sell/inventory/v1/offer/${offerId}`, { method: "PUT", body: offer });
    } else {
      const existing = await ebay(`/sell/inventory/v1/offer?sku=${encodeURIComponent(b.sku)}`).catch(() => ({ offers: [] }));
      offerId = existing.offers?.[0]?.offerId;
      if (offerId) await ebay(`/sell/inventory/v1/offer/${offerId}`, { method: "PUT", body: offer });
      else offerId = (await ebay(`/sell/inventory/v1/offer`, { method: "POST", body: offer })).offerId;
    }

    if (!b.publish) return NextResponse.json({ offerId, status: "saved" });

    const pub = await ebay(`/sell/inventory/v1/offer/${offerId}/publish`, { method: "POST" });
    const host = process.env.EBAY_ENV === "sandbox" ? "https://www.sandbox.ebay.com" : "https://www.ebay.com";
    return NextResponse.json({ offerId, status: "published", listingId: pub.listingId, url: `${host}/itm/${pub.listingId}` });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
