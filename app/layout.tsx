import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Schibsted_Grotesk } from "next/font/google";
import "./globals.css";
import { NAV_BRAND_SCRIPT } from "@/lib/navBrandScript";
import { profile } from "@/lib/profile";
import { THEME_COLORS } from "@/lib/themeColor";

const sans = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(profile.siteUrl),
  title: profile.tabTitle,
  description: profile.pitch,
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
};

// Runs before first paint so a saved or system dark theme never flashes light. A saved choice also sets the browser
// bar colour, with a tag of its own at the top of the head (see lib/themeColor.ts).
const THEME_SCRIPT = `try{var s=localStorage.getItem("theme"),t=s;if(t!=="light"&&t!=="dark"){t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.dataset.theme=t;if(s===t){var m=document.createElement("meta");m.setAttribute("name","theme-color");m.setAttribute("data-picked","");m.setAttribute("content",t==="dark"?"${THEME_COLORS.dark}":"${THEME_COLORS.light}");document.head.prepend(m)}}catch(e){}`;

// Who made the site, for search engines. The same facts as the About section.
const JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      name: profile.headline,
      url: profile.siteUrl,
      description: profile.pitch,
      author: { "@id": `${profile.siteUrl}/#alex` },
    },
    {
      "@type": "Person",
      "@id": `${profile.siteUrl}/#alex`,
      name: profile.name,
      url: profile.siteUrl,
      affiliation: { "@type": "CollegeOrUniversity", name: "University of Chicago" },
      sameAs: profile.links.filter((l) => l.href.startsWith("https://")).map((l) => l.href),
    },
  ],
}).replace(/</g, "\\u003c");

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* shows the nav's logo on a page opened part-way down, before the page's own script has loaded */}
        <script dangerouslySetInnerHTML={{ __html: NAV_BRAND_SCRIPT }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON_LD }} />
      </head>
      <body>
        {children}
        {/* Vercel Web Analytics: page views only, no cookies. The script is served from this site (/_vercel/insights),
            so the content security policy needs no outside host. Only on Vercel builds, and Analytics must be enabled
            in the Vercel project (Analytics tab) or the script 404s. */}
        {process.env.VERCEL === "1" && <script defer src="/_vercel/insights/script.js" />}
      </body>
    </html>
  );
}
