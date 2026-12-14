import type { MetadataRoute } from "next";
import { profile } from "@/lib/profile";
import { THEME_COLORS } from "@/lib/themeColor";

// The site's own manifest (/manifest.webmanifest), so a bookmark or a home-screen shortcut gets a name and an icon.
// A hosted app has its own, at /a/<id>/manifest.webmanifest.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${profile.headline} | ${profile.name}`,
    short_name: profile.headline,
    description: profile.pitch,
    start_url: "/",
    display: "browser",
    background_color: THEME_COLORS.light,
    theme_color: THEME_COLORS.light,
    icons: [
      { src: "/pwa-icon/192", sizes: "192x192", type: "image/png" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png" },
    ],
  };
}
