// Batch state is saved to your account (Vercel Blob via /api/batch), so a batch started on the
// phone can be sorted and reviewed on the desktop.
import type { Listing } from "./listing-schema";

export type BatchPhoto = {
  id: string;
  name: string;
  url?: string;
  access?: "public" | "private";
  bgScore?: number;
  thumbUrl?: string;
  thumbAccess?: "public" | "private";
  thumb?: string; // base64 preview, only on the device that uploaded it (not saved)
  error?: string;
};
export type BatchItem = {
  id: string;
  label: string;
  photoIds: string[];
  mainId?: string;
  stickyId?: string; // box-number sticky note photo, always shown last
  boxNumber?: string;
  itemNumber?: string;
  notes: string;
  status: "new" | "generating" | "ready" | "error" | "saved" | "scheduled" | "published";
  listing?: Listing;
  usage?: { input: number; output: number; searches: number };
  error?: string;
  ebayUrl?: string;
};
// cleared: ids of items and photos removed on purpose, so a merge with another device's copy doesn't bring them back.
export type Batch = { photos: BatchPhoto[]; items: BatchItem[]; cleared?: string[] };

export const PREFILL_KEY = "ebay-lister-prefill";

export type Prefill = {
  batchItemId: string;
  photos: { id: string; url: string; access: "public" | "private"; bgScore?: number; preview: string }[];
  mainId?: string;
  stickyId?: string;
  boxNumber?: string;
  itemNumber?: string;
  notes: string;
  listing?: Listing;
  usage?: BatchItem["usage"];
};

// Address the browser can show for a stored photo.
export function viewUrl(url?: string, access?: "public" | "private") {
  if (!url) return "";
  return access === "private" ? `/api/photo/view?u=${encodeURIComponent(url)}` : url;
}

export function previewOf(p: BatchPhoto) {
  return p.thumb ? `data:image/jpeg;base64,${p.thumb}` : viewUrl(p.thumbUrl ?? p.url, p.thumbUrl ? p.thumbAccess : p.access);
}

const strip = (b: Batch): Batch => ({ ...b, photos: b.photos.map(({ thumb: _t, ...p }) => p) });

export async function fetchBatch(): Promise<{ batch: Batch; updatedAt: string }> {
  const res = await fetch("/api/batch", { cache: "no-store" });
  const r = await res.json().catch(() => ({ error: `Server error ${res.status}` }));
  if (r.error) throw new Error(r.error);
  return { batch: r.batch ?? { photos: [], items: [] }, updatedAt: r.updatedAt ?? "" };
}

// Combines two copies of a batch: keeps everything from both, preferring `mine` where they overlap,
// and makes sure each photo belongs to only one item.
export function mergeBatch(mine: Batch, theirs: Batch): Batch {
  const cleared = [...new Set([...(mine.cleared ?? []), ...(theirs.cleared ?? [])])].slice(-2000);
  const gone = new Set(cleared);
  mine = { ...mine, photos: mine.photos.filter((p) => !gone.has(p.id)), items: mine.items.filter((i) => !gone.has(i.id)) };
  theirs = { ...theirs, photos: theirs.photos.filter((p) => !gone.has(p.id)), items: theirs.items.filter((i) => !gone.has(i.id)) };
  const photos = [...mine.photos];
  for (const p of theirs.photos) {
    const i = photos.findIndex((x) => x.id === p.id);
    if (i < 0) photos.push(p);
    else photos[i] = { ...p, ...Object.fromEntries(Object.entries(photos[i]).filter(([, v]) => v !== undefined)) };
  }
  const items = [...mine.items, ...theirs.items.filter((t) => !mine.items.some((m) => m.id === t.id))];
  const seen = new Set<string>();
  for (const it of items) it.photoIds = it.photoIds.filter((id) => !seen.has(id) && (seen.add(id), true));
  return { photos, items: items.filter((i) => i.photoIds.length), cleared };
}

// Saves; on a conflict (other device saved in between) merges and retries once.
export async function pushBatch(b: Batch, baseUpdatedAt: string): Promise<{ batch: Batch; updatedAt: string }> {
  let batch = strip(b);
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch("/api/batch", { method: "PUT", body: JSON.stringify({ batch, baseUpdatedAt }) });
    const j = await r.json().catch(() => ({ error: `Server error ${r.status}` }));
    if (r.ok) return { batch, updatedAt: j.updatedAt };
    if (r.status !== 409) throw new Error(j.error ?? `Could not save batch (${r.status})`);
    batch = mergeBatch(batch, j.batch);
    baseUpdatedAt = j.updatedAt;
  }
  throw new Error("Could not save the batch. Reload the page.");
}

// Used by the editor after a listing is written or sent.
export async function updateBatchItem(id: string, patch: Partial<BatchItem>) {
  const { batch, updatedAt } = await fetchBatch();
  const it = batch.items.find((x) => x.id === id);
  if (!it) return;
  Object.assign(it, patch);
  await pushBatch(batch, updatedAt).catch(() => {});
}

// Main photo: chosen one, else clearest background-removed shot, else first. Sticky note photo always last.
export function orderedPhotos(item: BatchItem, photos: BatchPhoto[]): BatchPhoto[] {
  const all = item.photoIds.map((id) => photos.find((p) => p.id === id)).filter((p): p is BatchPhoto => !!p && !!p.url);
  const sticky = all.find((p) => p.id === item.stickyId);
  const list = all.filter((p) => p !== sticky);
  const auto = list.reduce<BatchPhoto | null>((best, p) => ((p.bgScore ?? 0) >= 0.85 && (p.bgScore ?? 0) > (best?.bgScore ?? 0) ? p : best), null);
  const main = list.find((p) => p.id === item.mainId) ?? auto ?? list[0];
  const ordered = main ? [main, ...list.filter((p) => p !== main)] : list;
  return sticky ? [...ordered, sticky] : ordered;
}

// SKU (eBay Custom label) from the sticky note: "12-3", "J-10", or "12-X7Q2" when there's no item number.
export function skuFrom(box?: string | null, item?: string | null): string | null {
  // Keeps letters, numbers and hyphens, so a note that says "J-10" stays "J-10".
  const clean = (v?: string | null) =>
    (v ?? "").toUpperCase().replace(/^(BOX)\s*#?\s*/i, "").replace(/^#/, "").replace(/\s*-\s*/g, "-").replace(/[^A-Z0-9-]+/g, "").replace(/^-+|-+$/g, "");
  const b = clean(box);
  if (!b) return null;
  const i = clean(item);
  if (!i && b.includes("-")) return b; // the note already holds the full code, e.g. J-10
  if (!i) return `${b}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  return `${b}-${i}`;
}

// Start time for a scheduled listing: 9 AM local time on the chosen day (yyyy-mm-dd),
// kept inside eBay's 3 week limit.
export function scheduleIso(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(y, m - 1, d, 9, 0, 0).getTime();
  const max = Date.now() + 21 * 86_400_000 - 3_600_000;
  return new Date(Math.min(t, max)).toISOString();
}

export function defaultScheduleDay() {
  const d = new Date(Date.now() + 86_400_000); // tomorrow
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function scheduleBounds() {
  const f = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { min: f(new Date(Date.now() + 86_400_000)), max: f(new Date(Date.now() + 20 * 86_400_000)) };
}
