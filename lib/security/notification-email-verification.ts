type VerificationInput = {
  provider: string;
  accountEmail: string | null | undefined;
  profile?: unknown;
  accessToken?: string | null;
};

function readEmail(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const email = value.trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return null;
  }

  return email;
}

function isRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

export function isNotificationEmailVerified(
  email: unknown,
  verifiedEmail: unknown,
  verifiedAt: unknown
): boolean {
  const currentEmail = readEmail(email);
  const storedEmail = readEmail(verifiedEmail);

  return (
    currentEmail !== null &&
    currentEmail === storedEmail &&
    verifiedAt instanceof Date &&
    Number.isFinite(verifiedAt.getTime())
  );
}

export async function getVerifiedNotificationEmail(
  input: VerificationInput,
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  const email = readEmail(input.accountEmail);

  if (!email) {
    return null;
  }

  // Google verification
  if (input.provider === "google") {
    if (!isRecord(input.profile)) {
      return null;
    }

    const isAuthoritative =
      email.toLowerCase().endsWith("@gmail.com") ||
      (
        typeof input.profile.hd === "string" &&
        input.profile.hd.trim().length > 0
      );

    if (
      input.profile.email_verified === true &&
      readEmail(input.profile.email) === email &&
      isAuthoritative
    ) {
      return email;
    }

    return null;
  }

  // GitHub verification
  if (input.provider === "github") {
    if (!input.accessToken) {
      return null;
    }

    try {
      const response = await fetchImpl(
        "https://api.github.com/user/emails?per_page=100",
        {
          headers: {
            Authorization: `Bearer ${input.accessToken}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2026-03-10",
            "User-Agent": "TracePoint",
          },

          signal: AbortSignal.timeout(5000),
          cache: "no-store",
          redirect: "error",
        }
      );

      if (!response.ok) {
        return null;
      }

      const emails: unknown = await response.json();

      if (!Array.isArray(emails)) {
        return null;
      }

      const verified = emails.some(
        (entry: unknown) =>
          isRecord(entry) &&
          entry.verified === true &&
          readEmail(entry.email) === email
      );

      return verified ? email : null;
    } catch {
      return null;
    }
  }

  return null;
}