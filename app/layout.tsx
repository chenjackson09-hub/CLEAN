import type { Metadata, Viewport } from "next";
import { Assistant } from "next/font/google";
import "./globals.css";
import { LanguageProvider } from "@/lib/i18n/LanguageContext";

// One typeface that was designed for both Hebrew and English.
const assistant = Assistant({ subsets: ["latin", "hebrew"], variable: "--font-assistant" });

export const metadata: Metadata = {
  title: "Cindy",
  description: "Cindy — book verified cleaners near you.",
  // The home-screen app: name under the icon, iPhone icon, and "open full screen" on iPhone.
  // statusBarStyle "default" keeps the iPhone's top bar solid, so the page starts below it.
  applicationName: "Cindy",
  icons: { apple: "/icons/apple-touch-icon.png?v=2" },
  appleWebApp: { capable: true, title: "Cindy", statusBarStyle: "default" },
};

// viewportFit "cover" lets the app use the whole screen on phones with a notch; the bottom edge
// (home bar) is kept clear with env(safe-area-inset-bottom) — see --sab in globals.css.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={assistant.variable}>
      <body className="antialiased">
        <LanguageProvider>{children}</LanguageProvider>
      </body>
    </html>
  );
}
