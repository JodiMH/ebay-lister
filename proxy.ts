import { NextResponse, type NextRequest } from "next/server";

// Password-protects the whole app with HTTP basic auth (any username, APP_PASSWORD as password).
export function proxy(req: NextRequest) {
  const password = process.env.APP_PASSWORD?.trim();
  if (!password) {
    return new NextResponse("Set APP_PASSWORD in Vercel environment variables first.", { status: 500 });
  }
  const header = req.headers.get("authorization") ?? "";
  const [scheme, encoded] = header.split(" ");
  if (scheme === "Basic" && encoded) {
    const decoded = atob(encoded);
    const given = decoded.slice(decoded.indexOf(":") + 1);
    if (given.trim() === password) return NextResponse.next();
  }
  return new NextResponse("Password required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="eBay Lister"' },
  });
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|privacy).*)"] };
