import type { Metadata, Viewport } from "next";
import "@fontsource-variable/space-grotesk";
import "./globals.css";
import Effects from "@/components/Effects";

const base = process.env.PUBLIC_BASE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(base),
  title: "HumanInbox: only verified humans can message you",
  description:
    "A link for your bio. Only people verified with Self can write, one message per person per day, and they pay a small fee from their own wallet. Built on Celo.",
  openGraph: {
    title: "HumanInbox",
    description: "A DM link only real people can use. Proof of human, delivered.",
    images: ["/assets/og.png?v=2"],
  },
  twitter: { card: "summary_large_image", images: ["/assets/og.png?v=2"] },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0d0c09" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="backdrop" aria-hidden="true">
          <div className="grid" />
          <div className="blob b1" />
          <div className="blob b2" />
          <div className="blob b3" />
          <div className="grain" />
        </div>
        <header className="nav-wrap">
          <nav className="nav">
            <a href="/" className="brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/assets/logo-icon.png" alt="" /> HumanInbox
            </a>
            <div className="nav-links">
              <a href="/inbox">My inbox</a>
              <a href="/proof">Proof</a>
            </div>
          </nav>
        </header>
        {children}
        <Effects />
      </body>
    </html>
  );
}
