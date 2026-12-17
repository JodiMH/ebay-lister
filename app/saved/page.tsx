"use client";

import { useEffect, useState } from "react";

type Saved = { sku: string; offerId: string; title: string; image?: string; price?: string };

export default function SavedPage() {
  const [items, setItems] = useState<Saved[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [live, setLive] = useState<Record<string, string>>({});

  async function load() {
    setError(null);
    const r = await fetch("/api/ebay/saved").then((r) => r.json());
    if (r.error) setError(r.error);
    else setItems(r.items);
  }
  useEffect(() => {
    load();
  }, []);

  async function act(it: Saved, action: "publish" | "remove") {
    const q =
      action === "publish"
        ? `Publish "${it.title}" live on eBay at $${it.price}?`
        : `Remove "${it.title}" from the saved list? This can't be undone.`;
    if (!confirm(q)) return;
    setBusy(it.offerId);
    setError(null);
    const r = await fetch("/api/ebay/saved", { method: "POST", body: JSON.stringify({ action, offerId: it.offerId, sku: it.sku }) }).then((r) =>
      r.json(),
    );
    setBusy(null);
    if (r.error) return setError(r.error);
    if (action === "publish") setLive({ ...live, [it.offerId]: r.url });
    else setItems((x) => x?.filter((y) => y.offerId !== it.offerId) ?? null);
  }

  return (
    <main>
      <h1>Saved for later</h1>
      <p className="sub">
        Listings you saved but haven&apos;t published. eBay keeps them, but they don&apos;t appear in Seller Hub drafts.{" "}
        <a href="/">New listing</a> · <a href="/batch">Batch</a>
      </p>
      {error && <p className="err">{error}</p>}
      {!items && !error && <p className="muted">Loading from eBay...</p>}
      {items?.length === 0 && <p className="muted">Nothing saved right now.</p>}
      {items?.map((it) => (
        <section className="card row" key={it.offerId} style={{ alignItems: "center" }}>
          {it.image && <img src={it.image} alt="" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 8 }} />}
          <div style={{ flex: 1, minWidth: 200 }}>
            <b>{it.title}</b>
            <div className="muted">
              ${it.price} · SKU {it.sku}
            </div>
          </div>
          {live[it.offerId] ? (
            <a className="ok" href={live[it.offerId]} target="_blank">
              Live on eBay
            </a>
          ) : (
            <div className="row">
              <button className="primary" disabled={!!busy} onClick={() => act(it, "publish")}>
                Publish live
              </button>
              <button disabled={!!busy} onClick={() => act(it, "remove")}>
                Remove
              </button>
            </div>
          )}
        </section>
      ))}
    </main>
  );
}
