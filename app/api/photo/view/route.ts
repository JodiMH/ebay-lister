import { get } from "@vercel/blob";
import { blobToken } from "@/lib/blob-token";

// Shows a private Blob photo in the browser (the app's sign-in protects this route).
export async function GET(req: Request) {
  const u = new URL(req.url).searchParams.get("u");
  if (!u || !/^https:\/\/[a-z0-9.-]+\.blob\.vercel-storage\.com\//i.test(u)) return new Response("Bad photo address", { status: 400 });
  const r = await get(u, { access: "private", token: blobToken() }).catch(() => null);
  if (!r || r.statusCode !== 200) return new Response("Not found", { status: 404 });
  return new Response(r.stream, {
    headers: { "Content-Type": r.blob.contentType ?? "image/jpeg", "Cache-Control": "private, max-age=86400" },
  });
}
