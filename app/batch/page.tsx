"use client";

import { useEffect, useRef, useState } from "react";
import { makeThumb, pool, readJson, shrink, shrinkThumb, uploadPhoto } from "@/lib/client-photos";
import {
  loadBatch,
  orderedPhotos,
  PREFILL_KEY,
  saveBatch,
  type Batch,
  type BatchItem,
  type BatchPhoto,
  type Prefill,
} from "@/lib/batch-store";

const STATUS: Record<BatchItem["status"], string> = {
  new: "Not written yet",
  generating: "Claude is writing...",
  ready: "Listing ready to review",
  error: "Failed",
  saved: "Saved for later (not live)",
  published: "Live on eBay",
};

const newId = () => crypto.randomUUID();

export default function BatchPage() {
  const [batch, setBatch] = useState<Batch>({ photos: [], items: [] });
  const [loaded, setLoaded] = useState(false);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Latest batch for async callbacks.
  const ref = useRef(batch);
  ref.current = batch;

  useEffect(() => {
    setBatch(loadBatch());
    setLoaded(true);
    // Pick up changes made in the editor tab (status after sending to eBay).
    const onFocus = () => setBatch(loadBatch());
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  useEffect(() => {
    if (loaded) saveBatch(batch);
  }, [batch, loaded]);

  const update = (fn: (b: Batch) => Batch) => setBatch((b) => fn(structuredClone(b)));
  const patchPhoto = (id: string, patch: Partial<BatchPhoto>) =>
    update((b) => ({ ...b, photos: b.photos.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const patchItem = (id: string, patch: Partial<BatchItem>) =>
    update((b) => ({ ...b, items: b.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));

  async function addFiles(files: FileList | File[]) {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    const added = list.map((f) => ({ file: f, photo: { id: newId(), name: f.name } as BatchPhoto }));
    update((b) => {
      b.photos.push(...added.map((a) => a.photo));
      // Photos added after sorting go into their own item, ready to be moved.
      if (b.items.length && added.length) {
        b.items.push({ id: newId(), label: "New photos", photoIds: added.map((a) => a.photo.id), notes: "", status: "new" });
      }
      return b;
    });
    await pool(added, 3, async ({ file, photo }) => {
      try {
        const { blob, bgScore } = await shrink(file);
        const thumb = await makeThumb(blob);
        patchPhoto(photo.id, { thumb, bgScore });
        const res = await uploadPhoto(file.name, blob);
        patchPhoto(photo.id, { url: res.url, access: res.access });
      } catch (e) {
        patchPhoto(photo.id, { error: (e as Error).message });
      }
    });
  }

  const pending = batch.photos.filter((p) => !p.url && !p.error).length;
  const failed = batch.photos.filter((p) => p.error);
  const ready = batch.photos.filter((p) => p.url && p.thumb);

  async function sortPhotos() {
    setError(null);
    setBusy(`Claude is sorting ${ready.length} photos into items...`);
    try {
      // Keep the request under Vercel's 4.5 MB limit: smaller thumbnails for bigger batches.
      const size = ready.length > 120 ? 192 : ready.length > 60 ? 240 : 320;
      const thumbs = await Promise.all(ready.map((p) => (size < 320 ? shrinkThumb(p.thumb!, size, 0.6) : Promise.resolve(p.thumb!))));
      const r = await fetch("/api/group", { method: "POST", body: JSON.stringify({ thumbs }) }).then(readJson);
      if (r.error) throw new Error(r.error);
      const items: BatchItem[] = r.items.map((it: { label: string; photos: number[] }) => ({
        id: newId(),
        label: it.label,
        photoIds: it.photos.map((n) => ready[n - 1].id),
        notes: "",
        status: "new",
      }));
      update((b) => ({ ...b, items }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function movePhoto(photoId: string, from: string, to: string) {
    update((b) => {
      const src = b.items.find((i) => i.id === from)!;
      src.photoIds = src.photoIds.filter((id) => id !== photoId);
      if (src.mainId === photoId) src.mainId = undefined;
      if (to === "__new") b.items.push({ id: newId(), label: "New item", photoIds: [photoId], notes: "", status: "new" });
      else b.items.find((i) => i.id === to)!.photoIds.push(photoId);
      b.items = b.items.filter((i) => i.photoIds.length);
      return b;
    });
  }

  async function writeOne(item: BatchItem) {
    const photos = orderedPhotos(item, ref.current.photos).slice(0, 12);
    if (!photos.length) return;
    patchItem(item.id, { status: "generating", error: undefined });
    try {
      const r = await fetch("/api/generate", {
        method: "POST",
        body: JSON.stringify({ photos: photos.map((p) => ({ url: p.url, access: p.access })), notes: item.notes }),
      }).then(readJson);
      if (r.error) throw new Error(r.error);
      patchItem(item.id, { status: "ready", listing: r.listing, usage: r.usage, label: r.listing.titles.seo_classic });
    } catch (e) {
      patchItem(item.id, { status: "error", error: (e as Error).message });
    }
  }

  async function writeAll() {
    const todo = batch.items.filter((i) => i.status === "new" || i.status === "error");
    setBusy(`Writing ${todo.length} listings, two at a time. Keep this page open.`);
    await pool(todo, 2, writeOne);
    setBusy(null);
  }

  function openItem(item: BatchItem) {
    const photos = orderedPhotos(item, batch.photos);
    const pre: Prefill = {
      batchItemId: item.id,
      photos: photos.map((p) => ({
        id: p.id,
        url: p.url!,
        access: p.access!,
        bgScore: p.bgScore,
        preview: p.thumb ? `data:image/jpeg;base64,${p.thumb}` : p.url!,
      })),
      mainId: photos[0]?.id,
      notes: item.notes,
      listing: item.listing,
      usage: item.usage,
    };
    sessionStorage.setItem(PREFILL_KEY, JSON.stringify(pre));
    window.location.href = "/";
  }

  function clearBatch() {
    if (!confirm("Clear this whole batch? Items already sent to eBay stay on eBay.")) return;
    setBatch({ photos: [], items: [] });
  }

  const photo = (id: string) => batch.photos.find((p) => p.id === id);
  const toWrite = batch.items.filter((i) => i.status === "new" || i.status === "error").length;
  const usage = batch.items.reduce((n, i) => n + (i.usage ? 1 : 0), 0);

  return (
    <main>
      <h1>Batch listing</h1>
      <p className="sub">
        Drop photos of many items at once. Claude sorts them into items and writes each listing. <a href="/">Single item</a> · <a href="/saved">Saved for later</a>
      </p>

      <section className="card">
        <h2>1. Photos ({batch.photos.length})</h2>
        <div
          className={`drop ${over ? "over" : ""}`}
          onClick={() => fileInput.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            addFiles(e.dataTransfer.files);
          }}
        >
          Drop all your photos here or tap to choose
          <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />
        </div>
        {pending > 0 && <p className="muted">Uploading {pending} photos...</p>}
        {failed.length > 0 && (
          <p className="err">
            {failed.length} photos failed: {failed[0].error}
          </p>
        )}
        <div className="row" style={{ marginTop: 12 }}>
          <button className="primary" disabled={ready.length < 2 || pending > 0 || !!busy} onClick={sortPhotos}>
            {batch.items.length ? "Re-sort all photos" : "Sort into items"}
          </button>
          {batch.photos.length > 0 && <button onClick={clearBatch}>Clear batch</button>}
        </div>
        {batch.items.length > 0 && <p className="muted">Re-sorting replaces the current items and any listings already written.</p>}
      </section>

      {busy && <p className="muted">{busy}</p>}
      {error && <p className="err">{error}</p>}

      {batch.items.length > 0 && (
        <>
          <section className="card">
            <h2>2. Items ({batch.items.length})</h2>
            <p className="muted">
              Check each group. Use the menu under a photo to move it to another item. ★ marks the main eBay photo; tap ☆ to change it. Add
              measurements and notes per item before writing.
            </p>
            <div className="row">
              <button className="primary" disabled={!toWrite || !!busy} onClick={writeAll}>
                Write {toWrite} listing{toWrite === 1 ? "" : "s"}
              </button>
              {usage > 0 && <span className="muted">{usage} written so far</span>}
            </div>
          </section>

          {batch.items.map((item, idx) => {
            const ordered = orderedPhotos(item, batch.photos);
            const mainId = ordered[0]?.id;
            return (
              <section className="card" key={item.id}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <input
                    style={{ flex: 1, fontWeight: 600 }}
                    value={item.label}
                    onChange={(e) => patchItem(item.id, { label: e.target.value })}
                    aria-label={`Item ${idx + 1} name`}
                  />
                  <span className={item.status === "error" ? "err" : item.status === "published" || item.status === "saved" ? "ok" : "muted"}>
                    {STATUS[item.status]}
                  </span>
                </div>
                <div className="thumbs">
                  {item.photoIds.map((pid) => {
                    const p = photo(pid);
                    if (!p) return null;
                    return (
                      <div key={pid} style={{ width: 96 }}>
                        <img
                          src={p.thumb ? `data:image/jpeg;base64,${p.thumb}` : p.url}
                          alt=""
                          style={{ outline: pid === mainId ? "3px solid var(--accent)" : undefined }}
                        />
                        <button className="star" style={{ top: 2, bottom: "auto" }} onClick={() => patchItem(item.id, { mainId: pid })}>
                          {pid === mainId ? "★" : "☆"}
                        </button>
                        <select
                          value=""
                          style={{ padding: 2, fontSize: 12, marginTop: 2 }}
                          onChange={(e) => e.target.value && movePhoto(pid, item.id, e.target.value)}
                        >
                          <option value="">Move to...</option>
                          {batch.items
                            .filter((o) => o.id !== item.id)
                            .map((o) => (
                              <option key={o.id} value={o.id}>
                                {batch.items.indexOf(o) + 1}. {o.label.slice(0, 30)}
                              </option>
                            ))}
                          <option value="__new">New item</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
                {item.photoIds.length > 12 && <p className="flag">Only the first 12 photos are used. Move extras to another item.</p>}
                <label>Notes for Claude (measurements, identifiers, flaws)</label>
                <textarea
                  style={{ minHeight: 50 }}
                  value={item.notes}
                  onChange={(e) => patchItem(item.id, { notes: e.target.value })}
                  placeholder="P 21, L 27"
                />
                {item.error && <p className="err">{item.error}</p>}
                {item.listing && (
                  <p style={{ margin: "8px 0 0" }}>
                    <b>{item.listing.titles.seo_classic}</b>{" "}
                    <span className="muted">
                      ${item.listing.resale_value.low} to ${item.listing.resale_value.high}
                    </span>
                  </p>
                )}
                <div className="row" style={{ marginTop: 10 }}>
                  {(item.status === "new" || item.status === "error") && (
                    <button disabled={!!busy} onClick={() => writeOne(item)}>
                      Write this listing
                    </button>
                  )}
                  {item.status !== "generating" && (
                    <button className={item.status === "ready" ? "primary" : ""} onClick={() => openItem(item)}>
                      {item.listing ? "Review and send to eBay" : "Open in editor"}
                    </button>
                  )}
                  {item.ebayUrl && (
                    <a href={item.ebayUrl} target="_blank">
                      View on eBay
                    </a>
                  )}
                </div>
              </section>
            );
          })}
        </>
      )}
    </main>
  );
}
