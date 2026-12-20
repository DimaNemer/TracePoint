import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  getVerifiedNotificationEmail,
  isNotificationEmailVerified,
} from "../../lib/security/notification-email-verification";

const email = "owner@gmail.com";

describe("Google notification email verification", () => {
  it("accepts a verified matching Gmail address", async () => {
    const result =
      await getVerifiedNotificationEmail({
        provider: "google",
        accountEmail: email,
        profile: {
          email,
          email_verified: true,
        },
      });

    expect(result).toBe(email);
  });

  it("rejects an unverified email", async () => {
    const result =
      await getVerifiedNotificationEmail({
        provider: "google",
        accountEmail: email,
        profile: {
          email,
          email_verified: false,
        },
      });

    expect(result).toBeNull();
  });

  it("rejects a mismatching email", async () => {
    const result =
      await getVerifiedNotificationEmail({
        provider: "google",
        accountEmail: email,
        profile: {
          email: "another@gmail.com",
          email_verified: true,
        },
      });

    expect(result).toBeNull();
  });

  it("rejects missing profile information", async () => {
    const result =
      await getVerifiedNotificationEmail({
        provider: "google",
        accountEmail: email,
      });

    expect(result).toBeNull();
  });

  it("accepts a verified Workspace email", async () => {
    const address = "owner@example.com";

    const result =
      await getVerifiedNotificationEmail({
        provider: "google",
        accountEmail: address,
        profile: {
          email: address,
          email_verified: true,
          hd: "example.com",
        },
      });

    expect(result).toBe(address);
  });

  it("rejects non-authoritative Google emails", async () => {
    const address = "owner@example.com";

    const result =
      await getVerifiedNotificationEmail({
        provider: "google",
        accountEmail: address,
        profile: {
          email: address,
          email_verified: true,
        },
      });

    expect(result).toBeNull();
  });
});

describe("GitHub notification email verification", () => {
  it("accepts a verified matching email", async () => {
    const mockFetch = vi.fn<typeof fetch>();

    mockFetch.mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            email,
            verified: true,
            primary: true,
          },
        ]),
        { status: 200 }
      )
    );

    const result =
      await getVerifiedNotificationEmail(
        {
          provider: "github",
          accountEmail: email,
          accessToken: "test-token",
        },
        mockFetch
      );

    expect(result).toBe(email);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("rejects an unverified GitHub email", async () => {
    const mockFetch = vi.fn<typeof fetch>();

    mockFetch.mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            email,
            verified: false,
          },
        ]),
        { status: 200 }
      )
    );

    const result =
      await getVerifiedNotificationEmail(
        {
          provider: "github",
          accountEmail: email,
          accessToken: "test-token",
        },
        mockFetch
      );

    expect(result).toBeNull();
  });

  it("rejects a missing access token", async () => {
    const mockFetch = vi.fn<typeof fetch>();

    const result =
      await getVerifiedNotificationEmail(
        {
          provider: "github",
          accountEmail: email,
        },
        mockFetch
      );

    expect(result).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("handles provider failures", async () => {
    const mockFetch = vi.fn<typeof fetch>();

    mockFetch.mockRejectedValue(
      new Error("Network failure")
    );

    const result =
      await getVerifiedNotificationEmail(
        {
          provider: "github",
          accountEmail: email,
          accessToken: "test-token",
        },
        mockFetch
      );

    expect(result).toBeNull();
  });

  it("rejects unsuccessful provider responses", async () => {
    const mockFetch = vi.fn<typeof fetch>();

    mockFetch.mockResolvedValue(
      new Response(null, {
        status: 403,
      })
    );

    const result =
      await getVerifiedNotificationEmail(
        {
          provider: "github",
          accountEmail: email,
          accessToken: "test-token",
        },
        mockFetch
      );

    expect(result).toBeNull();
  });
});

describe("Stored notification email verification", () => {
  it("accepts matching verified email information", () => {
    expect(
      isNotificationEmailVerified(
        email,
        email,
        new Date()
      )
    ).toBe(true);
  });

  it("rejects a changed email", () => {
    expect(
      isNotificationEmailVerified(
        email,
        "another@gmail.com",
        new Date()
      )
    ).toBe(false);
  });

  it("rejects missing verification information", () => {
    expect(
      isNotificationEmailVerified(
        email,
        null,
        null
      )
    ).toBe(false);
  });

  it("rejects invalid verification dates", () => {
    expect(
      isNotificationEmailVerified(
        email,
        email,
        new Date("invalid")
      )
    ).toBe(false);
  });
});