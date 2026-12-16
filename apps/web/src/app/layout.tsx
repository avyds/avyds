import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/vazirmatn";
import { AuthProvider } from "@/providers/auth-provider";
import { chartTokens } from "@/lib/chart-tokens";
import { messages } from "@/lib/messages";
import "./globals.css";

function siteUrl(): URL {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL ??
    process.env.WEB_PUBLIC_URL ??
    "http://localhost:3000";

  try {
    return new URL(raw.replace(/\/+$/, ""));
  } catch {
    return new URL("http://localhost:3000");
  }
}

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: {
    default: messages.appTitle,
    template: `%s | ${messages.appTitle}`,
  },
  description: messages.appDescription,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Metadata is serialized outside the CSS cascade, so it needs a literal.
  themeColor: chartTokens.brand.canvas,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" data-scroll-behavior="smooth">
      <body className="min-h-screen font-sans text-ink antialiased">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
