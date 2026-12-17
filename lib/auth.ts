// Session cookie = HMAC of a fixed label keyed by APP_PASSWORD. Changing the password signs everyone out.
export const COOKIE = "lister_auth";

export function normalize(pw: string) {
  // Trim and undo phone "smart" punctuation so the same password works on every keyboard.
  return pw
    .normalize("NFKC")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .trim();
}

export async function sessionValue(password: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(normalize(password)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("ebay-lister-session-v1"));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}
