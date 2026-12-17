// Batch state lives in the browser (localStorage), so a batch survives reloads on the same device.
import type { Listing } from "./listing-schema";

export type BatchPhoto = { id: string; name: string; url?: string; access?: "public" | "private"; bgScore?: number; thumb?: string; error?: string };
export type BatchItem = {
  id: string;
  label: string;
  photoIds: string[];
  mainId?: string;
  notes: string;
  status: "new" | "generating" | "ready" | "error" | "saved" | "published";
  listing?: Listing;
  usage?: { input: number; output: number; searches: number };
  error?: string;
  ebayUrl?: string;
};
export type Batch = { photos: BatchPhoto[]; items: BatchItem[] };

export const BATCH_KEY = "ebay-lister-batch";
export const PREFILL_KEY = "ebay-lister-prefill";

export type Prefill = {
  batchItemId: string;
  photos: { id: string; url: string; access: "public" | "private"; bgScore?: number; preview: string }[];
  mainId?: string;
  notes: string;
  listing?: Listing;
  usage?: BatchItem["usage"];
};

export function loadBatch(): Batch {
  try {
    return JSON.parse(localStorage.getItem(BATCH_KEY) ?? "") as Batch;
  } catch {
    return { photos: [], items: [] };
  }
}

export function saveBatch(b: Batch) {
  try {
    localStorage.setItem(BATCH_KEY, JSON.stringify(b));
  } catch {
    // Storage full: keep going in memory; thumbnails are the bulk, drop them from the saved copy.
    localStorage.setItem(BATCH_KEY, JSON.stringify({ ...b, photos: b.photos.map((p) => ({ ...p, thumb: undefined })) }));
  }
}

export function updateBatchItem(id: string, patch: Partial<BatchItem>) {
  const b = loadBatch();
  const it = b.items.find((x) => x.id === id);
  if (!it) return;
  Object.assign(it, patch);
  saveBatch(b);
}

// Main photo: chosen one, else clearest background-removed shot, else first.
export function orderedPhotos(item: BatchItem, photos: BatchPhoto[]): BatchPhoto[] {
  const list = item.photoIds.map((id) => photos.find((p) => p.id === id)).filter((p): p is BatchPhoto => !!p && !!p.url);
  const auto = list.reduce<BatchPhoto | null>((best, p) => ((p.bgScore ?? 0) >= 0.85 && (p.bgScore ?? 0) > (best?.bgScore ?? 0) ? p : best), null);
  const main = list.find((p) => p.id === item.mainId) ?? auto ?? list[0];
  return main ? [main, ...list.filter((p) => p !== main)] : list;
}
