import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegister } from "@/components/PwaRegister";

export const metadata: Metadata = {
  title: "BookTracker — Super Book Scanner & Library",
  description:
    "Scan book ISBN barcodes, spot duplicates before buying, and level up your personal home library!",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "BookTracker",
  },
};

export const viewport: Viewport = {
  themeColor: "#e60012",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full text-slate-900">
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
