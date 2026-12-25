import type { Metadata, Viewport } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const schibsted = Schibsted_Grotesk({
  variable: "--font-schibsted",
  subsets: ["latin", "latin-ext"],
});

const description =
  "Plan the week around when people can work, publish it, and see who has confirmed before the shift starts.";

export const metadata: Metadata = {
  metadataBase: new URL("https://zorevashift.xyz"),
  title: { default: "Zoreva: availability and shift planning", template: "%s · Zoreva" },
  description,
  applicationName: "Zoreva",
  openGraph: {
    type: "website",
    siteName: "Zoreva",
    title: "Know who's coming to work",
    description,
    url: "/",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f4f4f9",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${schibsted.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
