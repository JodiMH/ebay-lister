import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, sessionValue } from "@/lib/auth";

// Everything except the sign-in page, privacy page and static files needs the app password.
export async function proxy(req: NextRequest) {
  const password = process.env.APP_PASSWORD;
  if (!password?.trim()) {
    return new NextResponse("Set APP_PASSWORD in Vercel environment variables, then redeploy.", { status: 500 });
  }
  const cookie = req.cookies.get(COOKIE)?.value;
  if (cookie && cookie === (await sessionValue(password))) return NextResponse.next();

  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Signed out. Reload the page and sign in." }, { status: 401 });
  }
  const login = new URL("/login", req.url);
  login.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|privacy|login|api/login).*)"],
};
