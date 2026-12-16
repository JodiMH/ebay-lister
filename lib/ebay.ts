// Minimal eBay REST client: OAuth, Taxonomy, Metadata, Account and Inventory APIs.
import { loadRefreshToken } from "./token-store";

const SANDBOX = process.env.EBAY_ENV?.trim().toLowerCase() === "sandbox";
export const API = SANDBOX ? "https://api.sandbox.ebay.com" : "https://api.ebay.com";
export const AUTH = SANDBOX ? "https://auth.sandbox.ebay.com" : "https://auth.ebay.com";
export const MARKETPLACE = "EBAY_US";

export const USER_SCOPES = [
  "https://api.ebay.com/oauth/api_scope",
  "https://api.ebay.com/oauth/api_scope/sell.inventory",
  "https://api.ebay.com/oauth/api_scope/sell.account",
];

function env(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Missing ${name} in Vercel environment variables.`);
  return v;
}

function basicAuth() {
  return "Basic " + Buffer.from(`${env("EBAY_CLIENT_ID")}:${env("EBAY_CLIENT_SECRET")}`).toString("base64");
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch(`${API}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: basicAuth(), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  const data = await res.json();
  if (!res.ok) {
    const id = env("EBAY_CLIENT_ID");
    if (body.grant_type === "refresh_token" && data.error === "invalid_grant") {
      throw new Error(
        "eBay rejected the saved connection (revoked or expired). Click Connect eBay again; it saves automatically.",
      );
    }
    throw new Error(
      `eBay sign-in failed: ${data.error_description ?? data.error ?? res.status} ` +
        `(mode: ${SANDBOX ? "sandbox" : "production"}, App ID ${id.slice(0, 12)}..., ` +
        `App ID has ${id.includes("-PRD-") ? "PRD" : id.includes("-SBX-") ? "SBX" : "no PRD/SBX"} marker)`,
    );
  }
  return data as { access_token: string; expires_in: number; refresh_token?: string; refresh_token_expires_in?: number };
}

export function authorizeUrl(state: string) {
  const p = new URLSearchParams({
    client_id: env("EBAY_CLIENT_ID"),
    redirect_uri: env("EBAY_RUNAME"),
    response_type: "code",
    scope: USER_SCOPES.join(" "),
    state,
  });
  return `${AUTH}/oauth2/authorize?${p}`;
}

export function exchangeCode(code: string) {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: env("EBAY_RUNAME") });
}

const cache: Record<string, { token: string; exp: number }> = {};

async function cached(key: string, fetcher: () => Promise<{ access_token: string; expires_in: number }>) {
  const hit = cache[key];
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const t = await fetcher();
  cache[key] = { token: t.access_token, exp: Date.now() + t.expires_in * 1000 };
  return t.access_token;
}

export const appToken = () =>
  cached("app", () => tokenRequest({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }));

export function clearUserToken() {
  delete cache.user;
}

// The connection saved by Connect eBay wins; EBAY_REFRESH_TOKEN is only a fallback.
export async function currentRefreshToken(): Promise<{ token: string; source: string } | null> {
  const saved = await loadRefreshToken();
  if (saved) return { token: saved.token, source: `saved by Connect eBay on ${saved.savedAt}` };
  const env = process.env.EBAY_REFRESH_TOKEN?.trim();
  if (env) return { token: env, source: "EBAY_REFRESH_TOKEN environment variable" };
  return null;
}

export const userToken = () =>
  cached("user", async () => {
    const rt = await currentRefreshToken();
    if (!rt) throw new Error("eBay is not connected yet. Click Connect eBay first.");
    return tokenRequest({ grant_type: "refresh_token", refresh_token: rt.token, scope: USER_SCOPES.join(" ") });
  });

export async function ebay<T = any>(
  path: string,
  opts: { method?: string; body?: unknown; user?: boolean } = {},
): Promise<T> {
  const token = opts.user === false ? await appToken() : await userToken();
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "Content-Language": "en-US",
      "Accept-Language": "en-US",
      "X-EBAY-C-MARKETPLACE-ID": MARKETPLACE,
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  if (res.status === 204) return {} as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const msg = (data.errors ?? []).map((e: any) => e.longMessage ?? e.message).join(" ") || `HTTP ${res.status}`;
    throw new Error(`eBay: ${msg}`);
  }
  return data as T;
}

// eBay condition IDs (Metadata API) mapped to Inventory API condition names.
export const CONDITION_ENUM: Record<string, string> = {
  "1000": "NEW",
  "1500": "NEW_OTHER",
  "1750": "NEW_WITH_DEFECTS",
  "2000": "CERTIFIED_REFURBISHED",
  "2010": "EXCELLENT_REFURBISHED",
  "2020": "VERY_GOOD_REFURBISHED",
  "2030": "GOOD_REFURBISHED",
  "2500": "SELLER_REFURBISHED",
  "2750": "LIKE_NEW",
  "2990": "PRE_OWNED_EXCELLENT",
  "3000": "USED_EXCELLENT",
  "3010": "PRE_OWNED_FAIR",
  "4000": "USED_VERY_GOOD",
  "5000": "USED_GOOD",
  "6000": "USED_ACCEPTABLE",
  "7000": "FOR_PARTS_OR_NOT_WORKING",
};
