import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegister } from "@/components/PwaRegister";

export const metadata: Metadata = {
  title: "BookTracker — ISBN Scanner & Book Catalog",
  description:
    "Scan book ISBN barcodes, check for duplicates before buying at bookstores, and organize your personal home library.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "BookTracker",
  },
};

export const viewport: Viewport = {
  themeColor: "#0f172a",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased dark">
      <body className="min-h-full bg-slate-950 text-slate-100">
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
