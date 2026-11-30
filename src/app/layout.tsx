import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HumanInbox: only verified humans can message you",
  description:
    "A link for your bio. Only people verified with Self can write, one message per person per day, and they pay a small fee from their own wallet. Celo.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f5f2ea" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav className="nav">
          <a href="/" className="brand">
            <span className="seal">✓</span> HumanInbox
          </a>
          <div className="nav-links">
            <a href="/inbox">My inbox</a>
            <a href="/proof">Proof</a>
          </div>
        </nav>
        {children}
      </body>
    </html>
  );
}
