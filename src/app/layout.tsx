import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Caveat, Montserrat, Source_Sans_3 } from "next/font/google";
import { Footer } from "@/components/site/Footer";
import { Header } from "@/components/site/Header";
import { NavProgress } from "@/components/site/NavProgress";
import { PublicChrome } from "@/components/site/PublicChrome";
import { VisitBeacon } from "@/components/site/VisitBeacon";
import { getSiteSettings } from "@/lib/content";
import { siteUrl } from "@/lib/site";
import "./globals.css";

const montserrat = Montserrat({
  subsets: ["latin"],
  weight: ["600", "700"],
  display: "swap",
  variable: "--font-montserrat",
});

// Handwriting for guestbook wish notes only (DESIGN.md 3).
const caveat = Caveat({
  subsets: ["latin"],
  weight: ["600"],
  display: "swap",
  variable: "--font-caveat",
});

const sourceSans = Source_Sans_3({
  subsets: ["latin"],
  weight: ["400", "600"],
  display: "swap",
  variable: "--font-source-sans",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: {
    default: "Pallikaranai Toastmasters Club",
    template: "%s | Pallikaranai Toastmasters Club",
  },
  description: "Pallikaranai Toastmasters Club, a public speaking club in Chennai. Guests are welcome at our Sunday meetings.",
  openGraph: {
    siteName: "Pallikaranai Toastmasters Club",
    locale: "en_IN",
    type: "website",
  },
  twitter: { card: "summary_large_image" },
  // The favicon (src/app/icon.svg, favicon.ico, apple-icon.png) is a generic speech-bubble symbol in
  // brand colours, never the logo, which must stay 72px or wider (CONSTITUTION.md 4).
};

export const viewport: Viewport = {
  themeColor: "#004165",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const settings = await getSiteSettings();
  return (
    <html lang="en-IN" className={`${montserrat.variable} ${sourceSans.variable} ${caveat.variable}`}>
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only z-50 rounded-button bg-happy-yellow px-4 py-3 font-heading font-semibold text-loyal-blue focus:not-sr-only focus:fixed focus:top-4 focus:left-4"
        >
          Skip to main content
        </a>
        {/* Public pages get the site header and <main>; admin pages bring their own (src/app/admin/).
            The footer, with the two Toastmasters statements, is on every page. */}
        {/* The top loading bar while a link opens another page, on the public site and the admin. */}
        <NavProgress />
        <PublicChrome header={<Header clubName={settings.club.name} />}>{children}</PublicChrome>
        <Footer settings={settings} />
        {/* Counts public page views for the admin visitor stats: no cookies, never admin pages (src/lib/visits/).
            usePathname waits for the URL on dynamic pages, so it streams in. */}
        <Suspense fallback={null}>
          <VisitBeacon />
        </Suspense>
      </body>
    </html>
  );
}
