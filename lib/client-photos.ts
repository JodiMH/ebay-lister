// Browser-side photo helpers shared by the single-item and batch pages.

// Loads a photo turned the right way up. iPhone photos are often stored sideways with a
// "rotate me" note (EXIF orientation); this applies it so uploads aren't sideways.
async function loadUpright(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return await createImageBitmap(file);
  }
}

// Shrinks a photo to at most 1600px on the long side as a JPEG before upload.
// Transparent areas (from background removal) become white, the eBay standard.
// Also scores how "background removed" it looks: share of edge pixels that are transparent or plain white.
export async function shrink(file: File): Promise<{ blob: Blob; bgScore: number }> {
  const bmp = await loadUpright(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);

  const probe = document.createElement("canvas");
  probe.width = w;
  probe.height = h;
  const pctx = probe.getContext("2d", { willReadFrequently: true })!;
  pctx.drawImage(bmp, 0, 0, w, h);
  const px = pctx.getImageData(0, 0, w, h).data;
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.03));
  let edge = 0;
  let clean = 0;
  const step = Math.max(1, Math.round(Math.max(w, h) / 400));
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      if (x >= band && x < w - band && y >= band && y < h - band) continue;
      const i = (y * w + x) * 4;
      edge++;
      const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
      if (a < 20 || (r > 238 && g > 238 && b > 238)) clean++;
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise<Blob>((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error("Could not read photo"))), "image/jpeg", 0.88),
  );
  return { blob, bgScore: edge ? clean / edge : 0 };
}


// Small JPEG (base64, no data: prefix) for sorting and for batch thumbnails.
export async function makeThumb(file: Blob, size = 320): Promise<string> {
  const bmp = await loadUpright(file);
  const scale = Math.min(1, size / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.65).split(",")[1];
}

export async function uploadPhoto(name: string, blob: Blob, kind = "photo"): Promise<{ url: string; access: "public" | "private" }> {
  const r = await fetch(`/api/photo?kind=${kind}&name=${encodeURIComponent(name.replace(/\.[^.]+$/, ""))}`, {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: blob,
  });
  const res = await readJson(r);
  if (!r.ok || res.error) throw new Error(res.error ?? `Upload failed (${r.status})`);
  return res;
}

// Reads a JSON reply, turning Vercel error pages (which aren't JSON) into a readable error.
// Without this, Safari shows "The string did not match the expected pattern."
export async function readJson(r: Response): Promise<any> {
  const text = await r.text();
  try {
    return JSON.parse(text);
  } catch {
    const why =
      r.status === 413
        ? "Too much data sent at once. Try fewer photos."
        : r.status === 504 || /timeout|timed out/i.test(text)
          ? "The server took too long (over 5 minutes). Try again, or use fewer photos for this item."
          : r.status === 401 || r.redirected
            ? "You were signed out. Reload the page and sign in."
            : `Server error ${r.status}${text ? `: ${text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160)}` : ""}`;
    return { error: why };
  }
}

// Re-encodes a base64 thumbnail smaller, so big batches fit in one sorting request.
export async function shrinkThumb(b64: string, size: number, quality: number): Promise<string> {
  const img = new Image();
  img.src = `data:image/jpeg;base64,${b64}`;
  await img.decode();
  const scale = Math.min(1, size / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality).split(",")[1];
}

// Runs async jobs with a small concurrency limit.
export async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

// Turns a stored photo a quarter turn clockwise and returns the new JPEG.
export async function rotateQuarter(src: string): Promise<Blob> {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`Could not load photo (${res.status})`);
  const bmp = await createImageBitmap(await res.blob());
  const c = document.createElement("canvas");
  c.width = bmp.height;
  c.height = bmp.width;
  const ctx = c.getContext("2d")!;
  ctx.translate(c.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(bmp, 0, 0);
  return new Promise<Blob>((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error("Could not turn photo"))), "image/jpeg", 0.9));
}
