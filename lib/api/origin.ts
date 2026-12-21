import { apiError } from "./response";

function getApplicationOrigin(request: Request): string | null {
  const configuredUrl =
    process.env.AUTH_URL || process.env.NEXTAUTH_URL;

  if (configuredUrl) {
    try {
      const url = new URL(configuredUrl);

      if (
        (url.protocol === "https:" ||
          url.protocol === "http:") &&
        !url.username &&
        !url.password
      ) {
        return url.origin;
      }

      return null;
    } catch {
      return null;
    }
  }

  try {
    const url = new URL(request.url);

    return url.protocol === "https:" ||
      url.protocol === "http:"
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

function parseOrigin(value: string): string | null {
  if (value !== value.trim() || value === "null") {
    return null;
  }

  try {
    const url = new URL(value);

    if (
      (url.protocol !== "https:" &&
        url.protocol !== "http:") ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      url.origin !== value
    ) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

export function validateRequestOrigin(
  request: Request
) {
  const origin = request.headers.get("origin");
  const expectedOrigin = getApplicationOrigin(request);

  if (
    !origin ||
    !expectedOrigin ||
    parseOrigin(origin) !== expectedOrigin
  ) {
    return apiError(
      "FORBIDDEN_ORIGIN",
      "Request origin is not allowed",
      403
    );
  }

  return null;
}
