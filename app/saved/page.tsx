"use client";

import { useEffect, useState } from "react";
import { readJson } from "@/lib/client-photos";

type Row = {
  kind: "saved" | "appManaged";
  sku: string;
  offerId?: string;
  title: string;
  image?: string;
  price?: string;
  live?: boolean;
};

const key = (r: Row) => `${r.kind}:${r.offerId ?? r.sku}`;

export default function SavedPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});

  useEffect(() => {
    fetch("/api/ebay/saved")
      .then(readJson)
      .then((r) => (r.error ? setError(r.error) : setRows(r.items)));
  }, []);

  async function act(r: Row, action: "publish" | "remove" | "move") {
    const q = {
      publish: `Publish "${r.title}" live on eBay at $${r.price}?`,
      remove: `Remove "${r.title}"? This can't be undone.`,
      move: `Move "${r.title}" so you can edit it in Seller Hub?\n\nThis ends the current listing and lists it again right away with the same details. It gets a new item number, and any watchers on the old one are lost.`,
    }[action];
    if (!confirm(q)) return;
    setBusy(key(r));
    setError(null);
    const res = await fetch("/api/ebay/saved", {
      method: "POST",
      body: JSON.stringify({ action, kind: r.kind, sku: r.sku, offerId: r.offerId }),
    }).then(readJson);
    setBusy(null);
    if (res.error) return setError(res.error);
    if (action === "remove") setRows((x) => x?.filter((y) => key(y) !== key(r)) ?? null);
    else setDone({ ...done, [key(r)]: res.url });
  }

  const saved = rows?.filter((r) => r.kind === "saved") ?? [];
  const managed = rows?.filter((r) => r.kind === "appManaged") ?? [];

  const card = (r: Row, actions: React.ReactNode) => (
    <section className="card row" key={key(r)} style={{ alignItems: "center" }}>
      {r.image && <img src={r.image} alt="" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 8 }} />}
      <div style={{ flex: 1, minWidth: 200 }}>
        <b>{r.title}</b>
        <div className="muted">
          ${r.price} · SKU {r.sku}
        </div>
      </div>
      {done[key(r)] ? (
        <a className="ok" href={done[key(r)]} target="_blank">
          Live on eBay (editable in Seller Hub)
        </a>
      ) : busy === key(r) ? (
        <span className="muted">Working...</span>
      ) : (
        <div className="row">{actions}</div>
      )}
    </section>
  );

  return (
    <main>
      <h1>Saved for later</h1>
      <p className="sub">
        <a href="/">New listing</a> · <a href="/batch">Batch</a>
      </p>
      {error && <p className="err">{error}</p>}
      {!rows && !error && <p className="muted">Loading...</p>}

      {rows && (
        <>
          <h2>Not published yet ({saved.length})</h2>
          {saved.length === 0 && <p className="muted">Nothing saved right now.</p>}
          {saved.map((r) =>
            card(
              r,
              <>
                <button className="primary" disabled={!!busy} onClick={() => act(r, "publish")}>
                  Publish live
                </button>
                <button disabled={!!busy} onClick={() => act(r, "remove")}>
                  Remove
                </button>
              </>,
            ),
          )}

          {managed.length > 0 && (
            <>
              <h2 style={{ marginTop: 24 }}>Older listings Seller Hub can&apos;t edit ({managed.length})</h2>
              <p className="muted">
                These were made before the app switched to normal listings. Move them once and you can edit them in Seller Hub.
              </p>
              {managed.map((r) =>
                card(
                  r,
                  r.live ? (
                    <button className="primary" disabled={!!busy} onClick={() => act(r, "move")}>
                      Move to Seller Hub
                    </button>
                  ) : (
                    <>
                      <button className="primary" disabled={!!busy} onClick={() => act(r, "publish")}>
                        Publish live
                      </button>
                      <button disabled={!!busy} onClick={() => act(r, "remove")}>
                        Remove
                      </button>
                    </>
                  ),
                ),
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
