import { NextResponse } from "next/server";
import { currentRefreshToken, ebay, MARKETPLACE } from "@/lib/ebay";
import { getStoreCategories } from "@/lib/trading";

// Lists the seller's business policies and inventory locations for the settings panel.
export async function GET() {
  if (!(await currentRefreshToken())) return NextResponse.json({ connected: false });
  try {
    const [f, p, r, l] = await Promise.all([
      ebay(`/sell/account/v1/fulfillment_policy?marketplace_id=${MARKETPLACE}`),
      ebay(`/sell/account/v1/payment_policy?marketplace_id=${MARKETPLACE}`),
      ebay(`/sell/account/v1/return_policy?marketplace_id=${MARKETPLACE}`),
      ebay(`/sell/inventory/v1/location?limit=100`),
    ]);
    const storeCategories = await getStoreCategories().catch(() => []);
    return NextResponse.json({
      connected: true,
      fulfillment: (f.fulfillmentPolicies ?? []).map((x: any) => ({ id: x.fulfillmentPolicyId, name: x.name })).sort((a: any, b: any) => a.name.localeCompare(b.name)),
      payment: (p.paymentPolicies ?? []).map((x: any) => ({ id: x.paymentPolicyId, name: x.name })),
      returns: (r.returnPolicies ?? []).map((x: any) => ({ id: x.returnPolicyId, name: x.name })),
      locations: (l.locations ?? []).map((x: any) => ({ id: x.merchantLocationKey, name: x.name ?? x.merchantLocationKey })),
      storeCategories,
    });
  } catch (e) {
    return NextResponse.json({ connected: true, error: (e as Error).message });
  }
}

// Creates a ship-from location (eBay requires one for Inventory API listings).
export async function POST(req: Request) {
  const { postalCode, country } = (await req.json()) as { postalCode: string; country?: string };
  if (!postalCode) return NextResponse.json({ error: "Enter a ZIP code." }, { status: 400 });
  try {
    await ebay(`/sell/inventory/v1/location/home`, {
      method: "POST",
      body: {
        location: { address: { postalCode, country: country ?? "US" } },
        locationTypes: ["WAREHOUSE"],
        merchantLocationStatus: "ENABLED",
        name: "Home",
      },
    });
    return NextResponse.json({ id: "home" });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
