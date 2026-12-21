// "Save for later" listings, kept as JSON in Vercel Blob until you publish them.
import { del, get, list, put } from "@vercel/blob";
import { blobToken } from "./blob-token";
import type { Photo } from "./photos";

export type SavedListing = {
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
  bestOffer?: boolean;
  autoAcceptPct?: number | null;
  autoDeclinePct?: number | null;
  storeCategoryId?: string | null;
  weightLb?: number | null;
  weightOz?: number | null;
  dims?: { l: number; w: number; h: number } | null;
  savedAt?: string;
};

const path = (sku: string) => `saved/${sku.replace(/[^a-z0-9_-]/gi, "_")}.json`;

export async function saveListing(l: SavedListing) {
  const body = JSON.stringify({ ...l, savedAt: new Date().toISOString() });
  const opts = { contentType: "application/json", addRandomSuffix: false, allowOverwrite: true, token: blobToken() } as const;
  try {
    await put(path(l.sku), body, { ...opts, access: "private" });
  } catch {
    await put(path(l.sku), body, { ...opts, access: "public", cacheControlMaxAge: 60 });
  }
}

async function read(pathname: string): Promise<SavedListing | null> {
  for (const access of ["private", "public"] as const) {
    try {
      const r = await get(pathname, { access, useCache: false, token: blobToken() });
      if (r && r.statusCode === 200) return JSON.parse(await new Response(r.stream).text());
    } catch {
      // try the other access type
    }
  }
  return null;
}

export const getSaved = (sku: string) => read(path(sku));

export async function listSaved(): Promise<SavedListing[]> {
  const out: SavedListing[] = [];
  let cursor: string | undefined;
  do {
    const r = await list({ prefix: "saved/", cursor, token: blobToken() });
    const items = await Promise.all(r.blobs.map((b) => read(b.pathname)));
    out.push(...items.filter((x): x is SavedListing => !!x));
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out.sort((a, b) => (b.savedAt ?? "").localeCompare(a.savedAt ?? ""));
}

export async function deleteSaved(sku: string) {
  const r = await list({ prefix: path(sku), token: blobToken() });
  if (r.blobs.length) await del(r.blobs.map((b) => b.url), { token: blobToken() });
}
