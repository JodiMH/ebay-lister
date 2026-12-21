"use client";

import { useEffect, useRef, useState } from "react";
import { makeThumb, pool, readJson, rotateQuarter, shrink, uploadPhoto } from "@/lib/client-photos";
import {
  fetchBatch,
  mergeBatch,
  orderedPhotos,
  PREFILL_KEY,
  previewOf,
  pushBatch,
  type Batch,
  type BatchItem,
  type BatchPhoto,
  type Prefill,
  viewUrl,
} from "@/lib/batch-store";

const STATUS: Record<BatchItem["status"], string> = {
  new: "Not written yet",
  generating: "Claude is writing...",
  ready: "Listing ready to review",
  error: "Failed",
  saved: "Saved for later (not live)",
  published: "Live on eBay",
  scheduled: "Scheduled in Seller Hub",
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

  // Saved copy on the server: when it was last saved, and whether we have unsaved changes.
  const updatedAt = useRef("");
  const dirty = useRef(false);
  const saving = useRef(false);
  const importedOld = useRef(false);

  // Keep this device's local previews when taking in a copy from the server.
  const withLocalThumbs = (incoming: Batch) => ({
    ...incoming,
    photos: incoming.photos.map((p) => ({ ...p, thumb: ref.current.photos.find((x) => x.id === p.id)?.thumb })),
  });

  async function pull() {
    if (dirty.current || saving.current) return;
    try {
      const r = await fetchBatch();
      setSync((x) => (x === "idle" || x === "saved" ? "saved" : x));
      if (r.updatedAt !== updatedAt.current) {
        updatedAt.current = r.updatedAt;
        setBatch(withLocalThumbs(r.batch));
      }
    } catch (e) {
      setError(`Could not load the batch: ${(e as Error).message}`);
    }
  }

  useEffect(() => {
    pull().then(() => {
      // Batches made before syncing existed were kept only on this device: bring them into the account.
      const OLD_KEY = "ebay-lister-batch";
      try {
        const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? "null") as Batch | null;
        if (old?.photos?.some((p) => p.url)) {
          old.photos = old.photos.filter((p) => p.url);
          dirty.current = true;
          importedOld.current = true;
          setBatch((b) => mergeBatch(b, old));
        } else localStorage.removeItem(OLD_KEY);
      } catch {
        // ignore a damaged old copy
      }
      setLoaded(true);
    });
    // Pick up changes from the other device or from the editor.
    const onFocus = () => pull();
    const onVisible = () => document.visibilityState === "visible" && pull();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    // Every 2 minutes while the page is on screen (each check uses some of the storage allowance).
    const t = setInterval(() => document.visibilityState === "visible" && pull(), 120_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(t);
    };
  }, []);

  // Save changes to the account shortly after they happen.
  const [sync, setSync] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!loaded || !dirty.current) return;
    // While photos are still uploading, wait and save once at the end (each save uses storage allowance).
    const uploading = ref.current.photos.some((p) => !p.url && !p.error);
    const t = setTimeout(async () => {
      if (uploading && ref.current.photos.some((p) => !p.url && !p.error)) return setTimeout(() => setTick((n) => n + 1), 3000);
      // A save is already running: try again right after it finishes.
      if (saving.current) return setTimeout(() => setTick((n) => n + 1), 500);
      saving.current = true;
      dirty.current = false;
      let failed = false;
      setSync("saving");
      try {
        const r = await pushBatch(ref.current, updatedAt.current);
        updatedAt.current = r.updatedAt;
        if (importedOld.current) {
          importedOld.current = false;
          localStorage.removeItem("ebay-lister-batch");
        }
        // If the other device had changes, show the merged result.
        if (JSON.stringify(r.batch.items) !== JSON.stringify(ref.current.items) || r.batch.photos.length !== ref.current.photos.length) {
          setBatch(withLocalThumbs(mergeBatch(ref.current, r.batch)));
        }
        setSync(dirty.current ? "saving" : "saved");
      } catch (e) {
        failed = true;
        dirty.current = true;
        setSync("error");
        setError(`Couldn't save the batch to your account: ${(e as Error).message}`);
        setTimeout(() => setTick((n) => n + 1), 60_000);
      } finally {
        saving.current = false;
        if (dirty.current && !failed) setTick((n) => n + 1);
      }
    }, 3000);
    return () => clearTimeout(t);
  }, [batch, loaded, tick]);

  const update = (fn: (b: Batch) => Batch) => {
    dirty.current = true;
    setBatch((b) => fn(structuredClone(b)));
  };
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
        // Small preview copy so the other device can show and sort it.
        const tb = await (await fetch(`data:image/jpeg;base64,${thumb}`)).blob();
        const t = await uploadPhoto(file.name, tb, "thumb");
        patchPhoto(photo.id, { thumbUrl: t.url, thumbAccess: t.access });
      } catch (e) {
        patchPhoto(photo.id, { error: (e as Error).message });
      }
    });
  }

  const pending = batch.photos.filter((p) => !p.url && !p.error).length;
  const failed = batch.photos.filter((p) => p.error);
  const ready = batch.photos.filter((p) => p.url && (p.thumbUrl || p.thumb));

  async function sortPhotos() {
    setError(null);
    setBusy(`Claude is sorting ${ready.length} photos into items...`);
    try {
      // The server reads the saved previews itself, so batch size isn't limited by upload size.
      const photos = ready.map((p) => (p.thumbUrl ? { url: p.thumbUrl, access: p.thumbAccess } : { url: p.url, access: p.access }));
      const r = await fetch("/api/group", { method: "POST", body: JSON.stringify({ photos }) }).then(readJson);
      if (r.error) throw new Error(r.error);
      const items: BatchItem[] = r.items.map((it: { label: string; photos: number[]; sticky_note_photo: number | null; box_number: string | null; item_number: string | null }) => ({
        id: newId(),
        label: it.label,
        photoIds: it.photos.map((n) => ready[n - 1].id),
        stickyId: it.sticky_note_photo ? ready[it.sticky_note_photo - 1]?.id : undefined,
        boxNumber: it.box_number ?? undefined,
        itemNumber: it.item_number ?? undefined,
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

  // Turns one photo a quarter turn clockwise: uploads the turned copy and replaces the old one.
  const [turning, setTurning] = useState<string | null>(null);
  async function turnPhoto(photoId: string) {
    const p = batch.photos.find((x) => x.id === photoId);
    if (!p?.url) return;
    setTurning(photoId);
    try {
      const blob = await rotateQuarter(viewUrl(p.url, p.access));
      const main = await uploadPhoto(p.name, blob);
      const thumbB64 = await makeThumb(blob);
      const thumbBytes = Uint8Array.from(atob(thumbB64), (ch) => ch.charCodeAt(0));
      const thumb = await uploadPhoto(p.name, new Blob([thumbBytes], { type: "image/jpeg" }), "thumb");
      const old = [p.url, p.thumbUrl].filter((u): u is string => !!u);
      update((b) => ({
        ...b,
        photos: b.photos.map((x) =>
          x.id === photoId ? { ...x, url: main.url, access: main.access, thumbUrl: thumb.url, thumbAccess: thumb.access, thumb: thumbB64 } : x,
        ),
      }));
      fetch("/api/photo/delete", { method: "POST", body: JSON.stringify({ urls: old }) }).catch(() => {});
    } catch (e) {
      setError(`Couldn't turn the photo: ${(e as Error).message}`);
    } finally {
      setTurning(null);
    }
  }

  // Deletes one photo from its item and from storage.
  function deletePhoto(photoId: string) {
    const p = batch.photos.find((x) => x.id === photoId);
    if (!confirm("Delete this photo?")) return;
    const urls = [p?.url, p?.thumbUrl].filter((u): u is string => !!u);
    update((b) => {
      for (const it of b.items) {
        it.photoIds = it.photoIds.filter((id) => id !== photoId);
        if (it.mainId === photoId) it.mainId = undefined;
        if (it.stickyId === photoId) it.stickyId = undefined;
      }
      return {
        ...b,
        photos: b.photos.filter((x) => x.id !== photoId),
        items: b.items.filter((i) => i.photoIds.length),
        cleared: [...(b.cleared ?? []), photoId].slice(-2000),
      };
    });
    fetch("/api/photo/delete", { method: "POST", body: JSON.stringify({ urls }) }).catch(() => {});
  }

  function movePhoto(photoId: string, from: string, to: string) {
    update((b) => {
      const src = b.items.find((i) => i.id === from)!;
      src.photoIds = src.photoIds.filter((id) => id !== photoId);
      if (src.mainId === photoId) src.mainId = undefined;
      if (src.stickyId === photoId) src.stickyId = undefined;
      const n = b.items.filter((i) => i.label.startsWith("New item")).length;
      if (to === "__new") b.items.push({ id: newId(), label: n ? `New item ${n + 1}` : "New item", photoIds: [photoId], notes: "", status: "new" });
      else b.items.find((i) => i.id === to)!.photoIds.push(photoId);
      // A listing written for the old set of photos is out of date: let it be written again.
      for (const it of b.items) {
        if ((it.id === from || it.id === to) && it.status !== "published" && it.status !== "scheduled" && it.listing) {
          it.status = "new";
          it.listing = undefined;
        }
      }
      b.items = b.items.filter((i) => i.photoIds.length);
      return b;
    });
  }

  async function writeOne(item: BatchItem) {
    // Claude sees up to 12 photos; keep the sticky note (last) in the set.
    const all = orderedPhotos(item, ref.current.photos);
    const photos = all.length > 12 ? [...all.slice(0, 11), all[all.length - 1]] : all;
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
        preview: previewOf(p),
      })),
      mainId: photos[0]?.id,
      stickyId: item.stickyId,
      boxNumber: item.boxNumber,
      itemNumber: item.itemNumber,
      notes: item.notes,
      listing: item.listing,
      usage: item.usage,
    };
    sessionStorage.setItem(PREFILL_KEY, JSON.stringify(pre));
    window.location.href = "/";
  }

  function clearBatch() {
    if (!confirm("Clear this whole batch? Items already sent to eBay stay on eBay.")) return;
    const urls = batch.photos.flatMap((p) => [p.url, p.thumbUrl]).filter((u): u is string => !!u);
    dirty.current = true;
    setBatch((b) => ({ photos: [], items: [], cleared: [...(b.cleared ?? []), ...b.photos.map((p) => p.id), ...b.items.map((i) => i.id)].slice(-2000) }));
    fetch("/api/photo/delete", { method: "POST", body: JSON.stringify({ urls }) }).catch(() => {});
  }

  const [storage, setStorage] = useState<{ totalBytes: number; totalCount: number; unusedBytes: number; unusedCount: number } | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const mb = (n: number) => `${(n / 1_048_576).toFixed(n < 10_485_760 ? 1 : 0)} MB`;
  async function checkStorage() {
    const r = await fetch("/api/storage").then(readJson).catch((e) => ({ error: (e as Error).message }));
    if (r.error) return setError(r.error);
    setStorage(r);
  }
  async function cleanStorage() {
    if (!storage?.unusedCount) return;
    if (!confirm(`Delete ${storage.unusedCount} left-over photos (${mb(storage.unusedBytes)})?\n\nThese aren't in this batch or in Saved for later. Listings already on eBay keep their own copies.`)) return;
    setCleaning(true);
    const r = await fetch("/api/storage", { method: "POST" }).then(readJson).catch((e) => ({ error: (e as Error).message }));
    setCleaning(false);
    if (r.error) return setError(r.error);
    await checkStorage();
  }

  // Deletes one item and its stored photos from the app. Anything already on eBay stays on eBay.
  async function removeItem(item: BatchItem) {
    const onEbay = item.status === "published" || item.status === "scheduled";
    if (!confirm(`Delete "${item.label}" and its ${item.photoIds.length} photos from this app?${onEbay ? "\n\nThe eBay listing is not affected." : "\n\nThis can't be undone."}`)) return;
    const ids = new Set(item.photoIds);
    const urls = batch.photos.filter((p) => ids.has(p.id)).flatMap((p) => [p.url, p.thumbUrl]).filter((u): u is string => !!u);
    dirty.current = true;
    setBatch((b) => ({
      photos: b.photos.filter((p) => !ids.has(p.id)),
      items: b.items.filter((i) => i.id !== item.id),
      cleared: [...(b.cleared ?? []), ...ids, item.id].slice(-2000),
    }));
    await fetch("/api/photo/delete", { method: "POST", body: JSON.stringify({ urls }) }).catch(() => {});
  }

  // Takes out items that are live or scheduled on eBay and deletes their stored photos.
  // eBay keeps its own copy of listing photos, so the listings aren't affected.
  async function clearListed() {
    const done = batch.items.filter((i) => i.status === "published" || i.status === "scheduled");
    if (!done.length) return;
    const ids = new Set(done.flatMap((i) => i.photoIds));
    if (!confirm(`Clear ${done.length} listed item${done.length > 1 ? "s" : ""} and delete their ${ids.size} photos from this app?\n\nThe listings on eBay keep their photos. Items not listed yet stay here.`)) return;
    const urls = batch.photos.filter((p) => ids.has(p.id)).flatMap((p) => [p.url, p.thumbUrl]).filter((u): u is string => !!u);
    dirty.current = true;
    setBatch((b) => ({
      photos: b.photos.filter((p) => !ids.has(p.id)),
      items: b.items.filter((i) => !done.some((d) => d.id === i.id)),
      cleared: [...(b.cleared ?? []), ...ids, ...done.map((d) => d.id)].slice(-2000),
    }));
    const r = await fetch("/api/photo/delete", { method: "POST", body: JSON.stringify({ urls }) }).then(readJson).catch((e) => ({ error: (e as Error).message }));
    if (r.error) alert(`The items were cleared, but some photos couldn't be deleted from storage: ${r.error}`);
  }

  const photo = (id: string) => batch.photos.find((p) => p.id === id);
  const listedCount = batch.items.filter((i) => i.status === "published" || i.status === "scheduled").length;
  const toWrite = batch.items.filter((i) => i.status === "new" || i.status === "error").length;
  const usage = batch.items.reduce((n, i) => n + (i.usage ? 1 : 0), 0);

  return (
    <main>
      <h1>
        Batch listing{" "}
        <span className={sync === "error" ? "err" : "muted"} style={{ fontSize: 13, fontWeight: 400 }}>
          {sync === "saving" ? "Saving to your account..." : sync === "saved" ? "✓ Synced with your account" : sync === "error" ? "Not saved" : "Connecting..."}
        </span>
      </h1>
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
          {listedCount > 0 && <button onClick={clearListed}>Clear listed items ({listedCount})</button>}
          {batch.photos.length > 0 && <button onClick={clearBatch}>Clear batch</button>}
        </div>
        {batch.items.length > 0 && <p className="muted">Re-sorting replaces the current items and any listings already written.</p>}
        <p className="muted" style={{ marginTop: 10 }}>
          {!storage ? (
            <button onClick={checkStorage}>Check photo storage</button>
          ) : (
            <>
              Photo storage: {mb(storage.totalBytes)} in {storage.totalCount} files.{" "}
              {storage.unusedCount > 0 ? (
                <button disabled={cleaning} onClick={cleanStorage}>
                  {cleaning ? "Cleaning up..." : `Free up ${mb(storage.unusedBytes)} (${storage.unusedCount} left-over photos)`}
                </button>
              ) : (
                "Nothing left over to clean up."
              )}
            </>
          )}
        </p>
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
                  <span className={item.status === "error" ? "err" : item.status === "published" || item.status === "scheduled" || item.status === "saved" ? "ok" : "muted"}>
                    {STATUS[item.status]}
                  </span>
                </div>
                <div className="thumbs">
                  {[...ordered.map((p) => p.id), ...item.photoIds.filter((id) => !ordered.some((p) => p.id === id))].map((pid) => {
                    const p = photo(pid);
                    if (!p) return null;
                    return (
                      <div key={pid} style={{ width: 96 }}>
                        <img
                          src={previewOf(p)}
                          alt=""
                          style={{ outline: pid === mainId ? "3px solid var(--accent)" : pid === item.stickyId ? "3px dashed #b4560a" : undefined }}
                        />
                        <button
                          className="star"
                          title="Box-number sticky note: always the last photo"
                          style={{ left: "auto", right: 2 }}
                          onClick={() => patchItem(item.id, { stickyId: item.stickyId === pid ? undefined : pid })}
                        >
                          {pid === item.stickyId ? "📝 Last" : "📝"}
                        </button>
                        <button className="star" style={{ top: 2, bottom: "auto" }} onClick={() => patchItem(item.id, { mainId: pid })}>
                          {pid === mainId ? "★" : "☆"}
                        </button>
                        <button className="star" title="Delete this photo" style={{ top: "auto", bottom: 30, left: 2 }} onClick={() => deletePhoto(pid)}>
                          🗑
                        </button>
                        <button
                          className="star"
                          title="Turn this photo a quarter turn"
                          style={{ top: 2, bottom: "auto", left: "auto", right: 2 }}
                          disabled={turning === pid}
                          onClick={() => turnPhoto(pid)}
                        >
                          {turning === pid ? "…" : "↻"}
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
                <div className="row" style={{ marginTop: 6 }}>
                  <span className="muted">Box #</span>
                  <input
                    style={{ width: 90 }}
                    value={item.boxNumber ?? ""}
                    placeholder="none"
                    onChange={(e) => patchItem(item.id, { boxNumber: e.target.value || undefined })}
                  />
                  <span className="muted">Item #</span>
                  <input
                    style={{ width: 70 }}
                    value={item.itemNumber ?? ""}
                    placeholder="none"
                    onChange={(e) => patchItem(item.id, { itemNumber: e.target.value || undefined })}
                  />
                  <span className="muted">Used as the eBay SKU. 📝 marks the sticky note photo, which always goes last.</span>
                </div>
                {item.photoIds.length > 24 && <p className="flag">eBay allows 24 photos per listing. The first 23 are used, plus the last photo (the sticky note).</p>}
                <label>Notes for Claude (measurements, identifiers, flaws)</label>
                <textarea
                  spellCheck
                  lang="en-US"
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
                  {item.status === "generating" && (
                    <button onClick={() => patchItem(item.id, { status: "new", error: undefined })}>Stuck? Start over</button>
                  )}
                  {item.ebayUrl && (
                    <a href={item.ebayUrl} target="_blank">
                      View on eBay
                    </a>
                  )}
                  <button style={{ marginLeft: "auto" }} onClick={() => removeItem(item)}>
                    Delete item
                  </button>
                </div>
              </section>
            );
          })}
        </>
      )}
    </main>
  );
}
