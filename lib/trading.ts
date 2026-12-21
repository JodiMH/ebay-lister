// eBay Trading API (classic listings). Listings made this way can be revised in Seller Hub,
// unlike Inventory API listings.
import { API, CONDITION_ENUM, ebay, userToken } from "./ebay";

const ENDPOINT = `${API}/ws/api.dll`;
const CONDITION_ID: Record<string, string> = Object.fromEntries(Object.entries(CONDITION_ENUM).map(([id, e]) => [e, id]));

const x = (s: string | number) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

export type ClassicListing = {
  sku: string;
  title: string;
  descriptionHtml: string;
  aspects: Record<string, string[]>;
  condition: string;
  conditionDescription?: string;
  imageUrls: string[];
  categoryId: string;
  price: number;
  fulfillmentPolicyId: string;
  paymentPolicyId: string;
  returnPolicyId: string;
  merchantLocationKey: string;
  bestOffer?: boolean;
  autoAcceptPct?: number | null;
  autoDeclinePct?: number | null;
  // ISO time. When set, eBay holds the listing in Seller Hub > Listings > Scheduled until then.
  scheduleAt?: string | null;
  storeCategoryId?: string | null;
  // Package weight and size for calculated shipping (e.g. Media Mail).
  weightLb?: number | null;
  weightOz?: number | null;
  dims?: { l: number; w: number; h: number } | null;
};

async function call(name: string, inner: string) {
  const token = await userToken();
  const body = `<?xml version="1.0" encoding="utf-8"?>
<${name}Request xmlns="urn:ebay:apis:eBLBaseComponents">
<ErrorLanguage>en_US</ErrorLanguage><WarningLevel>High</WarningLevel>
${inner}
</${name}Request>`;
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "X-EBAY-API-CALL-NAME": name,
      "X-EBAY-API-SITEID": "0",
      "X-EBAY-API-COMPATIBILITY-LEVEL": "1349",
      "X-EBAY-API-IAF-TOKEN": token,
      "Content-Type": "text/xml",
    },
    body,
  });
  const text = await res.text();
  const ack = text.match(/<Ack>(\w+)<\/Ack>/)?.[1];
  if (ack !== "Success" && ack !== "Warning") {
    const errors = [...text.matchAll(/<Errors>[\s\S]*?<\/Errors>/g)]
      .filter((m) => /<SeverityCode>Error<\/SeverityCode>/.test(m[0]))
      .map((m) => m[0].match(/<LongMessage>([\s\S]*?)<\/LongMessage>/)?.[1] ?? "")
      .filter(Boolean);
    throw new Error(`eBay: ${errors.join(" ") || `${name} failed (HTTP ${res.status})`}`);
  }
  return text;
}

async function postalCode(locationKey: string) {
  const loc = await ebay(`/sell/inventory/v1/location/${encodeURIComponent(locationKey)}`);
  return { postal: loc.location?.address?.postalCode as string, country: (loc.location?.address?.country as string) ?? "US" };
}

function itemXml(l: ClassicListing, where: { postal: string; country: string }) {
  const money = (pct: number) => ((l.price * pct) / 100).toFixed(2);
  const acc = l.autoAcceptPct && l.autoAcceptPct > 0 && l.autoAcceptPct < 100 ? l.autoAcceptPct : null;
  const dec = l.autoDeclinePct && l.autoDeclinePct > 0 && l.autoDeclinePct < 100 && (!acc || l.autoDeclinePct < acc) ? l.autoDeclinePct : null;
  const offers = l.bestOffer !== false;
  const conditionId = CONDITION_ID[l.condition];
  return `<Item>
<Title>${x(l.title)}</Title>
<Description><![CDATA[${l.descriptionHtml.replace(/]]>/g, "]]&gt;")}]]></Description>
<SKU>${x(l.sku)}</SKU>
<PrimaryCategory><CategoryID>${x(l.categoryId)}</CategoryID></PrimaryCategory>
<StartPrice currencyID="USD">${l.price.toFixed(2)}</StartPrice>
<Currency>USD</Currency>
<Country>${x(where.country)}</Country>
<PostalCode>${x(where.postal)}</PostalCode>
<Quantity>1</Quantity>
<ListingType>FixedPriceItem</ListingType>
${l.storeCategoryId ? `<Storefront><StoreCategoryID>${x(l.storeCategoryId)}</StoreCategoryID></Storefront>` : ""}
<ListingDuration>GTC</ListingDuration>
${l.scheduleAt ? `<ScheduleTime>${x(l.scheduleAt)}</ScheduleTime>` : ""}
${conditionId ? `<ConditionID>${conditionId}</ConditionID>` : ""}
${l.conditionDescription ? `<ConditionDescription>${x(l.conditionDescription)}</ConditionDescription>` : ""}
<PictureDetails>${l.imageUrls.slice(0, 24).map((u) => `<PictureURL>${x(u)}</PictureURL>`).join("")}</PictureDetails>
<ItemSpecifics>${Object.entries(l.aspects)
    .map(([k, vs]) => `<NameValueList><Name>${x(k)}</Name>${vs.map((v) => `<Value>${x(v)}</Value>`).join("")}</NameValueList>`)
    .join("")}</ItemSpecifics>
<BestOfferDetails><BestOfferEnabled>${offers}</BestOfferEnabled></BestOfferDetails>
${offers && (acc || dec) ? `<ListingDetails>${acc ? `<BestOfferAutoAcceptPrice currencyID="USD">${money(acc)}</BestOfferAutoAcceptPrice>` : ""}${dec ? `<MinimumBestOfferPrice currencyID="USD">${money(dec)}</MinimumBestOfferPrice>` : ""}</ListingDetails>` : ""}
${packageXml(l)}
<SellerProfiles>
<SellerShippingProfile><ShippingProfileID>${x(l.fulfillmentPolicyId)}</ShippingProfileID></SellerShippingProfile>
<SellerReturnProfile><ReturnProfileID>${x(l.returnPolicyId)}</ReturnProfileID></SellerReturnProfile>
<SellerPaymentProfile><PaymentProfileID>${x(l.paymentPolicyId)}</PaymentProfileID></SellerPaymentProfile>
</SellerProfiles>
</Item>`;
}

// Publishes a normal (Seller Hub editable) fixed-price listing. Returns the item ID.
export async function addClassicListing(l: ClassicListing): Promise<string> {
  const where = await postalCode(l.merchantLocationKey);
  if (!where.postal) throw new Error("Your ship-from location has no ZIP code. Add one in eBay settings.");
  const text = await call("AddFixedPriceItem", itemXml(l, where));
  const id = text.match(/<ItemID>(\d+)<\/ItemID>/)?.[1];
  if (!id) throw new Error("eBay did not return an item number.");
  return id;
}

export function itemUrl(id: string) {
  return `${API.includes("sandbox") ? "https://www.sandbox.ebay.com" : "https://www.ebay.com"}/itm/${id}`;
}

// eBay allows a scheduled start from about 15 minutes to 3 weeks ahead.
export function checkSchedule(iso?: string | null) {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) throw new Error("That start date isn't valid.");
  const now = Date.now();
  if (t < now + 15 * 60_000) throw new Error("Pick a start time at least 15 minutes from now.");
  if (t > now + 21 * 86_400_000) throw new Error("eBay only allows scheduling up to 3 weeks ahead. Pick an earlier date.");
  return new Date(t).toISOString();
}

// The seller's own eBay store categories (Seller Hub > Store > Store categories).
export async function getStoreCategories(): Promise<{ id: string; name: string }[]> {
  const text = await call("GetStore", "<LevelLimit>3</LevelLimit>");
  const out: { id: string; name: string }[] = [];
  for (const m of text.matchAll(/<CategoryID>(\d+)<\/CategoryID>\s*<Name>([\s\S]*?)<\/Name>/g)) {
    const name = m[2].replace(/&amp;/g, "&").replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
    if (!out.some((c) => c.id === m[1])) out.push({ id: m[1], name });
  }
  return out;
}

function packageXml(l: ClassicListing) {
  const lb = Math.max(0, Math.floor(l.weightLb ?? 0));
  const oz = Math.max(0, Math.round(l.weightOz ?? 0));
  const d = l.dims && l.dims.l > 0 && l.dims.w > 0 && l.dims.h > 0 ? l.dims : null;
  if (!lb && !oz && !d) return "";
  return `<ShippingPackageDetails>${
    lb || oz ? `<WeightMajor unit="lbs" measurementSystem="English">${lb}</WeightMajor><WeightMinor unit="oz" measurementSystem="English">${oz}</WeightMinor>` : ""
  }${
    d
      ? `<PackageLength unit="inches" measurementSystem="English">${Math.ceil(d.l)}</PackageLength><PackageWidth unit="inches" measurementSystem="English">${Math.ceil(d.w)}</PackageWidth><PackageDepth unit="inches" measurementSystem="English">${Math.ceil(d.h)}</PackageDepth>`
      : ""
  }</ShippingPackageDetails>`;
}
