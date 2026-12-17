import { ebay, ebayImageUrls } from "./ebay";
import { deleteSaved, type SavedListing } from "./saved-store";
import { addClassicListing } from "./trading";

// Publishes a saved listing as a normal eBay listing. Returns the eBay item number.
// With scheduleAt, it waits in Seller Hub > Listings > Scheduled until that time.
export async function publishSaved(b: SavedListing, scheduleAt?: string | null) {
  const imageUrls = await ebayImageUrls(b.photos);
  const id = await addClassicListing({ ...b, imageUrls, scheduleAt });
  await deleteSaved(b.sku).catch(() => {});
  return id;
}

// Moves a live app-managed (Inventory API) listing to a normal listing:
// ends the old one, lists it again the classic way, then deletes the app-managed record.
export async function moveToClassic(offerId: string) {
  const offer = await ebay(`/sell/inventory/v1/offer/${offerId}`);
  const sku = offer.sku as string;
  const item = await ebay(`/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`);
  const terms = offer.listingPolicies?.bestOfferTerms;
  const price = Number(offer.pricingSummary?.price?.value);
  const pct = (m?: { value: string }) => (m && price ? Math.round((Number(m.value) / price) * 100) : null);

  const listing = {
    sku,
    title: item.product?.title,
    descriptionHtml: offer.listingDescription ?? item.product?.description ?? "",
    aspects: item.product?.aspects ?? {},
    condition: item.condition,
    conditionDescription: item.conditionDescription,
    imageUrls: item.product?.imageUrls ?? [],
    categoryId: offer.categoryId,
    price,
    fulfillmentPolicyId: offer.listingPolicies?.fulfillmentPolicyId,
    paymentPolicyId: offer.listingPolicies?.paymentPolicyId,
    returnPolicyId: offer.listingPolicies?.returnPolicyId,
    merchantLocationKey: offer.merchantLocationKey,
    bestOffer: !!terms?.bestOfferEnabled,
    autoAcceptPct: pct(terms?.autoAcceptPrice),
    autoDeclinePct: pct(terms?.autoDeclinePrice),
  };

  if (offer.status === "PUBLISHED") await ebay(`/sell/inventory/v1/offer/${offerId}/withdraw`, { method: "POST" });
  let id: string;
  try {
    id = await addClassicListing(listing);
  } catch (e) {
    throw new Error(
      `${(e as Error).message} The old listing was ended; it is still saved in the app-managed list, so nothing is lost. Send this message to Claude.`,
    );
  }
  await ebay(`/sell/inventory/v1/offer/${offerId}`, { method: "DELETE" }).catch(() => {});
  await ebay(`/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`, { method: "DELETE" }).catch(() => {});
  return id;
}
