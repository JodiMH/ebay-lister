import { NextResponse } from "next/server";
import { authorizeUrl } from "@/lib/ebay";

export async function GET() {
  try {
    return NextResponse.redirect(authorizeUrl("connect"));
  } catch (e) {
    return new NextResponse((e as Error).message, { status: 500 });
  }
}
