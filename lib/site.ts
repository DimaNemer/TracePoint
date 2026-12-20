const configuredUrl =
  process.env.SITE_URL?.trim();

export const site = {
  name: "TracePoint",

  description:
    "Monitor API uptime, track response times, detect failures, and investigate incidents with TracePoint.",

  url: configuredUrl
    ? new URL(configuredUrl)
    : undefined,
};

export const isSiteIndexable =
  process.env.SITE_INDEXABLE === "true" &&
  site.url?.protocol === "https:";