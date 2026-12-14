import type { MetadataRoute } from "next";
import { profile } from "@/lib/profile";

export default function sitemap(): MetadataRoute.Sitemap {
  // the build time: the site is rebuilt on every change
  return [
    { url: profile.siteUrl, lastModified: new Date(), changeFrequency: "weekly", priority: 1 },
  ];
}
