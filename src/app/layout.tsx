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

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
