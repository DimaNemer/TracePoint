import type { MetadataRoute } from "next";

import {
  site,
  isSiteIndexable,
} from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  if (!isSiteIndexable || !site.url) {
    return [];
  }

  return [
    {
      url: new URL(
        "/",
        site.url
      ).toString(),

      changeFrequency: "monthly",
      priority: 1,
    },
  ];
}