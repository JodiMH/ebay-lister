import "./globals.css";
import type { ReactNode } from "react";

export const metadata = { title: "eBay Lister", description: "Drop photos, get an eBay listing" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
