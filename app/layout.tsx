import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import {
  site,
  isSiteIndexable,
} from "@/lib/site";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: site.url,

  title: {
    default: site.name,
    template: "%s | TracePoint",
  },

  description: site.description,

  applicationName: site.name,

  keywords: [
    "API monitoring",
    "Uptime monitoring",
    "Response time monitoring",
    "Incident management",
    "Endpoint monitoring",
    "TracePoint",
  ],

  robots: {
    index: isSiteIndexable,
    follow: isSiteIndexable,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        {children}
      </body>
    </html>
  );
}