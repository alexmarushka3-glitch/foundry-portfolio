import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Schibsted_Grotesk } from "next/font/google";
import "./globals.css";
import { NAV_BRAND_SCRIPT } from "@/lib/navBrandScript";
import { profile } from "@/lib/profile";

const sans = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(profile.siteUrl),
  title: `${profile.headline} | ${profile.name}`,
  description: profile.pitch,
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#EEF0F0" },
    { media: "(prefers-color-scheme: dark)", color: "#12161A" },
  ],
};

// Runs before first paint so a saved or system dark theme never flashes light.
const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t!=="light"&&t!=="dark"){t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* shows the nav's logo on a page opened part-way down, before the page's own script has loaded */}
        <script dangerouslySetInnerHTML={{ __html: NAV_BRAND_SCRIPT }} />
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
