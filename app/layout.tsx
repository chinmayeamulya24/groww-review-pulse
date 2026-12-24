import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "Groww Review Pulse & Fee Clarifier",
  description: "Turns public Play Store reviews into a weekly product pulse and a fee explainer. Nothing is logged or drafted until a human approves.",
};
export const viewport: Viewport = { themeColor: "#FBFAF7", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${inter.variable} font-sans antialiased bg-cream text-ink`}>{children}</body>
    </html>
  );
}
