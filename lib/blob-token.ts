// Finds the Blob read-write token even when Vercel created it with a custom prefix
// (e.g. MYSTORE_READ_WRITE_TOKEN). Returns undefined when the store uses OIDC (BLOB_STORE_ID).
export function blobToken(): string | undefined {
  if (process.env.BLOB_READ_WRITE_TOKEN) return process.env.BLOB_READ_WRITE_TOKEN.replace(/\s+/g, "");
  for (const [k, v] of Object.entries(process.env)) {
    if (k.endsWith("_READ_WRITE_TOKEN") && v?.trim().startsWith("vercel_blob_rw_")) return v.replace(/\s+/g, "");
  }
  return undefined;
}

export function blobConfigured() {
  return !!blobToken() || !!process.env.BLOB_STORE_ID;
}
