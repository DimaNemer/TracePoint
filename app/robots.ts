import type { MetadataRoute } from "next";

import {
  site,
  isSiteIndexable,
} from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: "/api/",
    },

    ...(isSiteIndexable && site.url
      ? {
          sitemap: new URL(
            "/sitemap.xml",
            site.url
          ).toString(),
        }
      : {}),
  };
}