import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "LaLaMoz — پلتفرم مطالعه در جهان سه‌بعدی", template: "%s · LaLaMoz" },
  description: "تمرکز، یادگیری و مطالعه گروهی در محیط‌های سه‌بعدی آرام.",
  applicationName: "LaLaMoz",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "LaLaMoz" },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = {
  themeColor: "#090F1A",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark",
};

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <head>
        <link rel="manifest" href={`${basePath}/manifest.webmanifest`} />
        <link rel="icon" type="image/png" sizes="192x192" href={`${basePath}/icon-192.png`} />
        <link rel="apple-touch-icon" sizes="180x180" href={`${basePath}/apple-touch-icon.png`} />
        {/* iOS needs its own capable flag; Next only emits the Chromium one. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
      </head>
      <body>{children}</body>
    </html>
  );
}
