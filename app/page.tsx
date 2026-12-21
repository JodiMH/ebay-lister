"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Listing } from "@/lib/listing-schema";
import { readJson, shrink, uploadPhoto } from "@/lib/client-photos";
import { pickStoreCategory } from "@/lib/store-category";
import { matchCondition } from "@/lib/condition";
import { PREFILL_KEY, defaultScheduleDay, scheduleBounds, scheduleIso, skuFrom, updateBatchItem, type Prefill } from "@/lib/batch-store";

type Opt = { id: string; name: string };
type Setup = { connected: boolean; error?: string; fulfillment?: Opt[]; payment?: Opt[]; returns?: Opt[]; locations?: Opt[]; storeCategories?: Opt[] };
type Aspect = { name: string; required: boolean; usage?: string; multi: boolean; values: string[] };
type Condition = { id: string; enum: string; label: string };
type Photo = { id: string; preview: string; url?: string; access?: "public" | "private"; error?: string; bgScore?: number };
type Prefs = { fulfillment: string; payment: string; returns: string; location: string; autoAcceptPct?: string; autoDeclinePct?: string };

const PREFS_KEY = "ebay-lister-prefs";

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function descriptionHtml(l: Listing) {
  const d = l.description;
  const li = (k: string, v: string) => (v ? `<li><b>${k}:</b> ${esc(v)}</li>` : "");
  const meas = l.measurements.length
    ? `<p><b>Measurements</b></p><ul>${l.measurements.map((m) => li(m.label, m.value)).join("")}</ul>`
    : "";
  return `<p>${esc(d.intro)}</p><ul>${li("Size", d.size)}${li("Material", d.material)}<li><b>Features:</b><ul>${d.features
    .map((f) => `<li>${esc(f)}</li>`)
    .join("")}</ul></li>${li("Origin", d.origin)}${li("Condition", d.condition)}</ul>${meas}`;
}

function listingText(l: Listing, title: string) {
  const d = l.description;
  return [
    "Authentication Summary",
    `Era: ${l.authentication.era}`,
    `Vintage Indicators Found: ${l.authentication.vintage_indicators_found.join("; ") || "none confirmed from provided images"}`,
    `Collector Value Flag: ${l.authentication.collector_value_flag ? "Yes" : "No"}`,
    `Note: ${l.authentication.note}`,
    "",
    "Titles",
    `SEO-Classic: ${l.titles.seo_classic}`,
    `Trend-Aware: ${l.titles.trend_aware}`,
    `Using: ${title}`,
    "",
    "Description",
    d.intro,
    `Size: ${d.size}`,
    `Material: ${d.material}`,
    `Features:\n${d.features.map((f) => `- ${f}`).join("\n")}`,
    `Origin: ${d.origin}`,
    `Condition: ${d.condition}`,
    "",
    "Measurements",
    l.measurements.map((m) => `${m.label}: ${m.value}`).join("\n") || "None provided.",
    "",
    "Style Keywords",
    l.style_keywords.join(", "),
    "",
    "Resale Value",
    `$${l.resale_value.low} to $${l.resale_value.high}`,
    `Justification: ${l.resale_value.justification}`,
  ].join("\n");
}

export default function Home() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [prefs, setPrefs] = useState<Prefs>({ fulfillment: "", payment: "", returns: "", location: "", autoAcceptPct: "90", autoDeclinePct: "70" });
  const [zip, setZip] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [mainId, setMainId] = useState<string | null>(null);
  const [stickyId, setStickyId] = useState<string | null>(null);
  const [batchItemId, setBatchItemId] = useState<string | null>(null);
  const pendingListing = useRef<Listing | null>(null);
  const prefillSku = useRef<string | null>(null);
  const [over, setOver] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const [usage, setUsage] = useState<{ input: number; output: number; searches: number } | null>(null);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [price, setPrice] = useState("");
  const [cats, setCats] = useState<{ id: string; name: string; path: string }[]>([]);
  const [catQuery, setCatQuery] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [storeCat, setStoreCat] = useState("");
  const [filling, setFilling] = useState(false);
  const [pkg, setPkg] = useState({ lb: "", oz: "", l: "", w: "", h: "" });
  const [shipPolicy, setShipPolicy] = useState(""); // this listing only; blank = your default
  const storeCatManual = useRef(false);
  const [aspects, setAspects] = useState<Aspect[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [conditions, setConditions] = useState<Condition[]>([]);
  const [condition, setCondition] = useState("");
  const [condDesc, setCondDesc] = useState("");
  const [sku, setSku] = useState("");
  const [bestOffer, setBestOffer] = useState(true);
  const [scheduleDay, setScheduleDay] = useState("");
  const [bounds, setBounds] = useState({ min: "", max: "" });
  useEffect(() => {
    setScheduleDay(defaultScheduleDay());
    setBounds(scheduleBounds());
  }, []);
  // Store category follows the eBay category unless you pick one yourself.
  useEffect(() => {
    if (storeCatManual.current || !setup?.storeCategories?.length) return;
    const c = cats.find((x) => x.id === categoryId);
    if (c) setStoreCat(pickStoreCategory(`${c.path} > ${c.name}`, setup.storeCategories));
  }, [categoryId, cats, setup]);
  const [offerId, setOfferId] = useState<string | undefined>();
  const [result, setResult] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const saved = localStorage.getItem(PREFS_KEY);
    if (saved) setPrefs((p) => ({ ...p, ...JSON.parse(saved) }));
    // Opened from a batch: load that item's photos (and listing, if already written).
    const pre = sessionStorage.getItem(PREFILL_KEY);
    if (pre) {
      sessionStorage.removeItem(PREFILL_KEY);
      const f = JSON.parse(pre) as Prefill;
      setBatchItemId(f.batchItemId);
      setPhotos(f.photos.map((p) => ({ id: p.id, preview: p.preview, url: p.url, access: p.access, bgScore: p.bgScore })));
      setMainId(f.mainId ?? null);
      setStickyId(f.stickyId ?? null);
      prefillSku.current = skuFrom(f.boxNumber, f.itemNumber);
      setNotes(f.notes);
      if (f.listing) {
        applyListing(f.listing, f.usage ?? null);
        pendingListing.current = f.listing;
      }
    }
    loadSetup();
  }, []);

  function savePrefs(p: Prefs) {
    setPrefs(p);
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
    // Also save to the account so every device uses the same defaults.
    fetch("/api/prefs", { method: "POST", body: JSON.stringify(p) }).catch(() => {});
  }

  async function loadSetup() {
    const [s, server]: [Setup, { prefs: Partial<Prefs> | null }] = await Promise.all([
      fetch("/api/ebay/setup").then(readJson),
      fetch("/api/prefs")
        .then(readJson)
        .catch(() => ({ prefs: null })),
    ]);
    if (server.prefs) {
      // Account-wide defaults win over this device's older choices (blank values don't override).
      const filled = Object.fromEntries(Object.entries(server.prefs).filter(([, v]) => v !== "" && v != null));
      setPrefs((p) => ({ ...p, ...filled }));
    }
    setSetup(s);
    if (s.connected && pendingListing.current) {
      const l = pendingListing.current;
      pendingListing.current = null;
      searchCategories(l.ebay.category_query, l);
    }
    // Keep saved choices that still exist on eBay; default to the only option when there is just one.
    setPrefs((p) => {
      const pick = (cur: string, list?: Opt[]) =>
        cur && (!list || list.some((o) => o.id === cur)) ? cur : list?.length === 1 ? list[0].id : "";
      const next = {
        ...p,
        fulfillment: pick(p.fulfillment, s.fulfillment),
        payment: pick(p.payment, s.payment),
        returns: pick(p.returns, s.returns),
        location: pick(p.location, s.locations),
      };
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      return next;
    });
  }

  async function createLocation() {
    setError(null);
    const r = await fetch("/api/ebay/setup", { method: "POST", body: JSON.stringify({ postalCode: zip }) }).then(readJson);
    if (r.error) return setError(r.error);
    savePrefs({ ...prefs, location: r.id });
    loadSetup();
  }

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    for (const file of list) {
      const id = crypto.randomUUID();
      setPhotos((p) => [...p, { id, preview: URL.createObjectURL(file) }]);
      try {
        const { blob, bgScore } = await shrink(file);
        setPhotos((p) => p.map((x) => (x.id === id ? { ...x, bgScore } : x)));
        const res = await uploadPhoto(file.name, blob);
        setPhotos((p) => p.map((x) => (x.id === id ? { ...x, url: res.url, access: res.access } : x)));
      } catch (e) {
        const msg = /heic|heif/i.test(file.name)
          ? "HEIC photo could not be read in this browser. Export as JPEG or use Safari."
          : (e as Error).message;
        setPhotos((p) => p.map((x) => (x.id === id ? { ...x, error: msg } : x)));
      }
    }
  }, []);

  // Main photo: the one you starred, otherwise the clearest background-removed shot, otherwise the first.
  // The box-number sticky note photo always goes last.
  const allUploaded = photos.filter((p) => p.url);
  const sticky = allUploaded.find((p) => p.id === stickyId);
  const uploaded = allUploaded.filter((p) => p !== sticky);
  const autoMain = uploaded.reduce<Photo | null>((best, p) => ((p.bgScore ?? 0) >= 0.85 && (p.bgScore ?? 0) > (best?.bgScore ?? 0) ? p : best), null);
  const main = uploaded.find((p) => p.id === mainId) ?? autoMain ?? uploaded[0];
  const ordered = main ? [main, ...uploaded.filter((p) => p !== main)] : uploaded;
  const ready = sticky ? [...ordered, sticky] : ordered;
  const uploading = photos.some((p) => !p.url && !p.error);

  async function generate() {
    setBusy("Claude is authenticating the item and checking comps. This can take a minute or two.");
    setError(null);
    setResult(null);
    setOfferId(undefined);
    try {
      const sent = ready;
      const r = await fetch("/api/generate", {
        method: "POST",
        body: JSON.stringify({ photos: sent.map((p) => ({ url: p.url, access: p.access })), notes }),
      }).then(readJson);
      if (r.error) throw new Error(r.error);
      const l: Listing = r.listing;
      applyListing(l, r.usage);
      // Claude spotted the sticky note photo (numbered in the order sent).
      const sn = l.ebay.sticky_note_photo;
      if (sn && !stickyId && sent[sn - 1]) setStickyId(sent[sn - 1].id);
      if (batchItemId) updateBatchItem(batchItemId, { listing: l, usage: r.usage, status: "ready", error: undefined });
      if (setup?.connected) await searchCategories(l.ebay.category_query, l);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function applyListing(l: Listing, u: { input: number; output: number; searches: number } | null) {
    storeCatManual.current = false;
    setShipPolicy("");
    setPkg({ lb: "", oz: "", l: "", w: "", h: "" });
    setListing(l);
    setUsage(u);
    setTitle(l.titles.seo_classic);
    setDesc(descriptionHtml(l));
    setPrice(String(l.ebay.suggested_price));
    setCondition(l.ebay.condition);
    setCondDesc(l.ebay.condition_description);
    // SKU from the box-number sticky note when there is one.
    setSku(
      prefillSku.current ??
        skuFrom(l.ebay.box_number, l.ebay.item_number) ??
        `EL-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    );
    setCatQuery(l.ebay.category_query);
  }

  async function searchCategories(q: string, l = listing) {
    const r = await fetch(`/api/ebay/category?q=${encodeURIComponent(q)}`).then(readJson);
    if (r.error) return setError(r.error);
    setCats(r.suggestions);
    if (r.suggestions[0]) await pickCategory(r.suggestions[0].id, l);
  }

  async function pickCategory(id: string, l = listing) {
    setCategoryId(id);
    const r = await fetch(`/api/ebay/category?id=${id}`).then(readJson);
    if (r.error) return setError(r.error);
    const as: Aspect[] = r.aspects;
    setAspects(as);
    setConditions(r.conditions);
    // Pick the option that means the same grade as Claude's (eBay's labels vary by category).
    const match = matchCondition(l?.ebay.condition, r.conditions as Condition[]);
    if (match) setCondition(match.enum);
    const specifics = l?.ebay.item_specifics ?? [];
    const v: Record<string, string> = {};
    for (const a of as) {
      const hit = specifics.find((s) => s.name.toLowerCase() === a.name.toLowerCase());
      if (hit) v[a.name] = hit.value;
    }
    // No brand seen in the photos: eBay's standard value is "Unbranded".
    const brand = as.find((a) => a.name.toLowerCase() === "brand");
    if (brand && !v[brand.name]) v[brand.name] = "Unbranded";
    setValues(v);

    // Then have Claude fill the rest of this category's specifics from the photos. Your own edits win.
    const empty = as.filter((a) => !v[a.name] || a.name === brand?.name);
    if (!l || !empty.length || !ready.length) return;
    setFilling(true);
    try {
      const context = [l.titles.seo_classic, l.description.intro, ...l.ebay.item_specifics.map((x) => `${x.name}: ${x.value}`)].join("\n");
      const r = await fetch("/api/aspects", {
        method: "POST",
        body: JSON.stringify({ photos: ready.map((p) => ({ url: p.url, access: p.access })), context, aspects: empty }),
      }).then(readJson);
      if (r.values) setValues((cur) => {
        const next = { ...cur };
        for (const [k, val] of Object.entries(r.values as Record<string, string>)) if (!cur[k] || (k === brand?.name && cur[k] === "Unbranded")) next[k] = val;
        return next;
      });
    } catch {
      // Filling extras is a bonus; the listing still works without it.
    } finally {
      setFilling(false);
    }
  }

  async function sendToEbay(publish: boolean, schedule = false) {
    const scheduleAt = schedule ? scheduleIso(scheduleDay) : null;
    const when = scheduleAt ? new Date(scheduleAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "";
    if (
      publish &&
      !confirm(
        schedule
          ? `Send "${title}" to Seller Hub as a scheduled listing at $${price}?\n\nBuyers can't see it until ${when}, when it goes live on its own. Edit it or change the start time in Seller Hub > Listings > Scheduled.`
          : `Publish "${title}" live on eBay at $${price}?`,
      )
    )
      return;
    setBusy(schedule ? "Sending to Seller Hub..." : publish ? "Publishing to eBay..." : "Saving for later...");
    setError(null);
    setResult(null);
    try {
      const aspectsBody: Record<string, string[]> = {};
      for (const [k, val] of Object.entries(values)) {
        const parts = val.split(";").map((s) => s.trim()).filter(Boolean);
        if (parts.length) aspectsBody[k] = parts;
      }
      const missing = aspects.filter((a) => a.required && !aspectsBody[a.name]).map((a) => a.name);
      if (missing.length) throw new Error(`Fill in required item specifics: ${missing.join(", ")}`);
      const r = await fetch("/api/ebay/list", {
        method: "POST",
        body: JSON.stringify({
          sku,
          title,
          // The item number (SKU) goes at the bottom of the description too.
          descriptionHtml: sku && !desc.includes(esc(sku)) ? `${desc}\n<p>Item # ${esc(sku)}</p>` : desc,
          aspects: aspectsBody,
          condition,
          conditionDescription: condDesc,
          photos: ready.map((p) => ({ url: p.url, access: p.access })),
          categoryId,
          storeCategoryId: storeCat || null,
          weightLb: Number(pkg.lb) || null,
          weightOz: Number(pkg.oz) || null,
          dims: Number(pkg.l) && Number(pkg.w) && Number(pkg.h) ? { l: Number(pkg.l), w: Number(pkg.w), h: Number(pkg.h) } : null,
          price: Number(price),
          fulfillmentPolicyId: shipPolicy || prefs.fulfillment,
          paymentPolicyId: prefs.payment,
          returnPolicyId: prefs.returns,
          merchantLocationKey: prefs.location,
          publish,
          scheduleAt,
          bestOffer,
          autoAcceptPct: Number(prefs.autoAcceptPct) || null,
          autoDeclinePct: Number(prefs.autoDeclinePct) || null,
          offerId,
        }),
      }).then(readJson);
      if (r.error) throw new Error(r.error);
      setOfferId(r.offerId);
      if (batchItemId) updateBatchItem(batchItemId, { status: r.status === "saved" ? "saved" : r.status, ebayUrl: r.url });
      setResult(
        r.status === "scheduled"
          ? `Sent to Seller Hub. It's under <a href="https://www.ebay.com/sh/lst/scheduled" target="_blank">Listings &gt; Scheduled</a> and goes live ${new Date(r.scheduleAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} unless you change it. To go live sooner, edit it there and change the start time.`
          : r.status === "published"
          ? `Live on eBay, and you can edit it in Seller Hub: <a href="${r.url}" target="_blank">${r.url}</a>`
          : `Saved for later (SKU ${sku}). Find it under <a href="/saved">Saved for later</a> in this app, or click Publish live now.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function reset() {
    setBatchItemId(null);
    setPhotos([]);
    setMainId(null);
    setNotes("");
    setListing(null);
    setResult(null);
    setError(null);
    setCats([]);
    setAspects([]);
    setOfferId(undefined);
  }

  const settingsDone = setup?.connected && prefs.fulfillment && prefs.payment && prefs.returns && prefs.location;
  // Always shown up top: required ones plus the sizing basics.
  const isMain = (a: Aspect) => a.required || /^(size type|size|department|country\/region of manufacture)$/i.test(a.name);
  const otherAspects = aspects.filter((a) => !isMain(a));

  return (
    <main>
      <h1>eBay Lister</h1>
      <p className="sub">
        Drop photos of one item. Claude authenticates it, writes the listing, and sends it to eBay.{" "}
        {batchItemId ? <a href="/batch">← Back to batch</a> : <a href="/batch">Have lots of items? Use batch mode</a>} · <a href="/saved">Saved for later</a>
      </p>

      <details className="card" open={!settingsDone}>
        <summary>
          eBay settings (defaults for every listing) {settingsDone ? <span className="ok">✓ ready</span> : <span className="flag">needs setup</span>}
        </summary>
        {!setup && <p className="muted">Checking eBay connection...</p>}
        {setup && !setup.connected && (
          <p>
            eBay isn't connected yet. <a href="/api/ebay/connect">Connect eBay</a>, then follow the steps on the page it returns to.
          </p>
        )}
        {setup?.error && <p className="err">{setup.error}</p>}
        {setup?.connected && !setup.error && (
          <>
            <div className="grid">
              {(
                [
                  ["fulfillment", "Shipping policy", setup.fulfillment],
                  ["payment", "Payment policy", setup.payment],
                  ["returns", "Return policy", setup.returns],
                  ["location", "Ship-from location", setup.locations],
                ] as const
              ).map(([key, label, list]) => (
                <div key={key}>
                  <label>{label}</label>
                  <select value={prefs[key]} onChange={(e) => savePrefs({ ...prefs, [key]: e.target.value })}>
                    <option value="">Choose...</option>
                    {(list ?? []).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            {!setup.locations?.length && (
              <div className="row" style={{ marginTop: 10 }}>
                <input style={{ maxWidth: 160 }} placeholder="Ship-from ZIP" value={zip} onChange={(e) => setZip(e.target.value)} />
                <button onClick={createLocation}>Add location</button>
              </div>
            )}
            {!setup.fulfillment?.length && (
              <p className="muted">
                No business policies found. Create shipping, payment and return policies in eBay Seller Hub (Account, Business policies), then reload.
              </p>
            )}
          </>
        )}
      </details>

      <section className="card">
        <h2>1. Photos</h2>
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
          Drop photos here or tap to choose (front, back, tags, flaws)
          <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />
        </div>
        {photos.length > 0 && (
          <div className="thumbs">
            {photos.map((p) => (
              <div key={p.id} title={p.error ?? (p.url ? "Uploaded" : "Uploading...")}>
                <img
                  src={p.preview}
                  alt=""
                  style={{
                    opacity: p.url ? 1 : 0.4,
                    outline: p.error ? "2px solid #b00020" : main?.id === p.id ? "3px solid var(--accent)" : undefined,
                  }}
                />
                <button
                  title="Remove this photo from the listing"
                  onClick={() => {
                    setPhotos((x) => x.filter((y) => y.id !== p.id));
                    if (batchItemId) {
                      const left = photos.filter((y) => y.id !== p.id).map((y) => y.id);
                      updateBatchItem(batchItemId, { photoIds: left });
                    }
                  }}
                >
                  ×
                </button>
                {p.url && (
                  <button
                    className="star"
                    title="Use as main eBay photo"
                    onClick={() => setMainId(p.id)}
                  >
                    {main?.id === p.id ? "★ Main" : "☆"}
                  </button>
                )}
                {p.url && (
                  <button
                    className="star"
                    title="Box-number sticky note: always the last photo"
                    style={{ left: "auto", right: 2 }}
                    onClick={() => setStickyId(stickyId === p.id ? null : p.id)}
                  >
                    {stickyId === p.id ? "📝 Last" : "📝"}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {main && (
          <p className="muted">
            ★ Main photo goes first on eBay{mainId ? "" : autoMain ? " (picked because it has a clean background)" : ""}. Tap ☆ on another photo to change it.
          </p>
        )}
        {photos.some((p) => p.error) && <p className="err">{photos.find((p) => p.error)?.error}</p>}

        <label>Notes for Claude (measurements, identifiers, flaws)</label>
        <textarea
          spellCheck
          lang="en-US"
          placeholder={"P 21, L 27, S 18, A 24\nTalon zipper, small stain on left cuff"}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <div className="row" style={{ marginTop: 12 }}>
          <button className="primary" disabled={!ready.length || uploading || !!busy} onClick={generate}>
            {listing ? "Regenerate listing" : "Create listing"}
          </button>
          {listing && <button onClick={reset}>Start next item</button>}
          {uploading && <span className="muted">Uploading photos...</span>}
        </div>
      </section>

      {busy && <p className="muted">{busy}</p>}
      {error && <p className="err">{error}</p>}

      {listing && (
        <>
          <section className="card">
            <h2>2. Authentication</h2>
            <p>
              <b>Era:</b> {listing.authentication.era}
              <br />
              <b>Collector value:</b> {listing.authentication.collector_value_flag ? "Yes" : "No"}
            </p>
            <b>Vintage indicators found</b>
            <ul>
              {listing.authentication.vintage_indicators_found.length ? (
                listing.authentication.vintage_indicators_found.map((v) => <li key={v}>{v}</li>)
              ) : (
                <li>None confirmed from provided images</li>
              )}
            </ul>
            {listing.authentication.note && <p className="flag">Note: {listing.authentication.note}</p>}
          </section>

          <section className="card">
            <h2>3. Listing</h2>
            <label>Title</label>
            <div className="row">
              <button onClick={() => setTitle(listing.titles.seo_classic)}>SEO-Classic</button>
              <button onClick={() => setTitle(listing.titles.trend_aware)}>Trend-Aware</button>
            </div>
            <label>
              &nbsp;<span className={`count ${title.length > 80 ? "over" : ""}`}>{title.length}/80</span>
            </label>
            <input spellCheck lang="en-US" value={title} onChange={(e) => setTitle(e.target.value)} />

            <label>Description (HTML sent to eBay)</label>
            <textarea spellCheck lang="en-US" style={{ minHeight: 160 }} value={desc} onChange={(e) => setDesc(e.target.value)} />
            <details>
              <summary className="muted">Preview</summary>
              <div dangerouslySetInnerHTML={{ __html: desc }} />
            </details>

            <label>Style keywords</label>
            <div className="chips">
              {listing.style_keywords.map((k) => (
                <span key={k}>{k}</span>
              ))}
            </div>

            <label>Resale value</label>
            <p style={{ margin: 0 }}>
              <b>
                ${listing.resale_value.low} to ${listing.resale_value.high}
              </b>{" "}
              <span className="muted">{listing.resale_value.justification}</span>
            </p>

            <div className="row" style={{ marginTop: 12 }}>
              <button onClick={() => navigator.clipboard.writeText(listingText(listing, title))}>Copy full listing text</button>
              {usage && (
                <span className="muted">
                  {usage.input.toLocaleString()} in / {usage.output.toLocaleString()} out tokens, {usage.searches} web searches
                </span>
              )}
            </div>
          </section>

          <section className="card">
            <h2>4. Send to eBay</h2>
            {settingsDone && (
              <p className="muted" style={{ marginTop: -6 }}>
                Using your defaults: shipping <b>{policyName(setup?.fulfillment, prefs.fulfillment)}</b>, returns{" "}
                <b>{policyName(setup?.returns, prefs.returns)}</b>, payment <b>{policyName(setup?.payment, prefs.payment)}</b>. Change them in
                eBay settings at the top.
              </p>
            )}
            {!setup?.connected ? (
              <p className="muted">Connect eBay in settings above to send this listing.</p>
            ) : (
              <>
                <div className="grid">
                  <div>
                    <label>Price (USD)</label>
                    <input type="number" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
                  </div>
                  <div>
                    <label>SKU</label>
                    <input value={sku} onChange={(e) => setSku(e.target.value)} />
                  </div>
                </div>

                <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
                  <input type="checkbox" style={{ width: "auto" }} checked={bestOffer} onChange={(e) => setBestOffer(e.target.checked)} />
                  Accept offers (Best Offer)
                </label>
                {bestOffer && (
                  <div className="grid">
                    <div>
                      <label>Auto-accept at % of price {pctHint(prefs.autoAcceptPct, price)}</label>
                      <input type="number" min="1" max="99" placeholder="off" value={prefs.autoAcceptPct ?? ""} onChange={(e) => savePrefs({ ...prefs, autoAcceptPct: e.target.value })} />
                    </div>
                    <div>
                      <label>Auto-decline below % of price {pctHint(prefs.autoDeclinePct, price)}</label>
                      <input type="number" min="1" max="99" placeholder="off" value={prefs.autoDeclinePct ?? ""} onChange={(e) => savePrefs({ ...prefs, autoDeclinePct: e.target.value })} />
                    </div>
                  </div>
                )}

                <label>Category</label>
                <div className="row">
                  <input style={{ flex: 1 }} value={catQuery} onChange={(e) => setCatQuery(e.target.value)} />
                  <button onClick={() => searchCategories(catQuery)}>Search</button>
                </div>
                <select style={{ marginTop: 6 }} value={categoryId} onChange={(e) => pickCategory(e.target.value)}>
                  {cats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.path ? `${c.path} > ` : ""}
                      {c.name}
                    </option>
                  ))}
                </select>

                {!!setup?.fulfillment?.length && (
                  <>
                    <label>Shipping for this listing</label>
                    <select value={shipPolicy || prefs.fulfillment} onChange={(e) => setShipPolicy(e.target.value === prefs.fulfillment ? "" : e.target.value)}>
                      {setup.fulfillment.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                          {o.id === prefs.fulfillment ? " (your default)" : ""}
                        </option>
                      ))}
                    </select>
                  </>
                )}

                <label>Package weight and size (optional, for calculated shipping like Media Mail)</label>
                <div className="row" style={{ alignItems: "center", gap: 6 }}>
                  <input style={{ width: 60 }} inputMode="numeric" placeholder="0" value={pkg.lb} onChange={(e) => setPkg({ ...pkg, lb: e.target.value })} /> lb
                  <input style={{ width: 60 }} inputMode="numeric" placeholder="0" value={pkg.oz} onChange={(e) => setPkg({ ...pkg, oz: e.target.value })} /> oz
                  <span className="muted" style={{ marginLeft: 12 }}>Box (inches):</span>
                  <input style={{ width: 50 }} inputMode="decimal" placeholder="L" value={pkg.l} onChange={(e) => setPkg({ ...pkg, l: e.target.value })} />
                  ×
                  <input style={{ width: 50 }} inputMode="decimal" placeholder="W" value={pkg.w} onChange={(e) => setPkg({ ...pkg, w: e.target.value })} />
                  ×
                  <input style={{ width: 50 }} inputMode="decimal" placeholder="H" value={pkg.h} onChange={(e) => setPkg({ ...pkg, h: e.target.value })} />
                </div>

                {!!setup?.storeCategories?.length && (
                  <>
                    <label>Store category</label>
                    <select
                      value={storeCat}
                      onChange={(e) => {
                        storeCatManual.current = true;
                        setStoreCat(e.target.value);
                      }}
                    >
                      <option value="">None</option>
                      {setup.storeCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}

                <div className="grid">
                  <div>
                    <label>Condition</label>
                    <select value={condition} onChange={(e) => setCondition(e.target.value)}>
                      {(conditions.length ? conditions : [{ id: "", enum: condition, label: condition }]).map((c) => (
                        <option key={c.enum} value={c.enum}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label>Condition notes</label>
                    <input spellCheck lang="en-US" value={condDesc} onChange={(e) => setCondDesc(e.target.value)} />
                  </div>
                </div>

                {aspects.length > 0 && (
                  <>
                    <h2 style={{ marginTop: 18 }}>Item specifics</h2>
                    {filling && <p className="muted">Claude is filling in more item specifics from your photos...</p>}
                    <p className="muted">* required. Separate multiple values with a semicolon.</p>
                    <div className="grid">
                      {aspects
                        .filter(isMain)
                        .map((a) => (
                          <AspectField key={a.name} a={a} value={values[a.name] ?? ""} onChange={(v) => setValues({ ...values, [a.name]: v })} />
                        ))}
                    </div>
                    <details style={{ marginTop: 10 }}>
                      <summary className="muted">
                        Optional specifics ({otherAspects.filter((a) => values[a.name]).length} filled of {otherAspects.length})
                      </summary>
                      <div className="grid">
                        {otherAspects.map((a) => (
                          <AspectField key={a.name} a={a} value={values[a.name] ?? ""} onChange={(v) => setValues({ ...values, [a.name]: v })} />
                        ))}
                      </div>
                    </details>
                  </>
                )}

                <div className="row" style={{ marginTop: 16 }}>
                  <button disabled={!settingsDone || !categoryId || !!busy} onClick={() => sendToEbay(false)}>
                    Save for later (not live)
                  </button>
                  <button className="primary" disabled={!settingsDone || !categoryId || !!busy} onClick={() => sendToEbay(true)}>
                    Publish live
                  </button>
                </div>
                <div className="row" style={{ marginTop: 8, alignItems: "center" }}>
                  <button disabled={!settingsDone || !categoryId || !!busy || !scheduleDay} onClick={() => sendToEbay(true, true)}>
                    Send to Seller Hub (scheduled)
                  </button>
                  <label className="muted" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    goes live
                    <input type="date" value={scheduleDay} min={bounds.min} max={bounds.max} onChange={(e) => setScheduleDay(e.target.value)} />
                    at 9 AM
                  </label>
                </div>
                <p className="muted" style={{ marginTop: 4 }}>
                  Scheduled listings wait in Seller Hub under Listings &gt; Scheduled, where you can edit anything. Buyers can't see them until the start time.
                </p>
                {!settingsDone && <p className="flag">Finish eBay settings above first.</p>}
                {result && <p className="ok" dangerouslySetInnerHTML={{ __html: result }} />}
              </>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function policyName(list: Opt[] | undefined, id: string) {
  return list?.find((o) => o.id === id)?.name ?? "not set";
}

function pctHint(pct: string | undefined, price: string) {
  const p = Number(pct);
  const v = Number(price);
  return p > 0 && p < 100 && v > 0 ? <span className="muted">(${((v * p) / 100).toFixed(2)})</span> : <span className="muted">(off)</span>;
}

function AspectField({ a, value, onChange }: { a: Aspect; value: string; onChange: (v: string) => void }) {
  const id = `aspect-${a.name}`;
  return (
    <div className={`aspect ${a.required ? "req" : ""}`}>
      <label htmlFor={id}>{a.name}</label>
      {a.values.length > 0 && a.values.length <= 60 && !a.multi ? (
        // Short list of eBay's allowed values (e.g. Size Type): a dropdown.
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose...</option>
          {value && !a.values.includes(value) && <option value={value}>{value}</option>}
          {a.values.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      ) : (
        <input id={id} list={`${id}-list`} value={value} onChange={(e) => onChange(e.target.value)} />
      )}
      {a.values.length > 60 || a.multi ? (
        <datalist id={`${id}-list`}>
          {a.values.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      ) : null}
    </div>
  );
}
