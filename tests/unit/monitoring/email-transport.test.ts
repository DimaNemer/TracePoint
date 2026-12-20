import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  createResendTransport,
} from "../../../lib/monitoring/email-transport";

const message = {
  notificationId: "test-notification",

  to: "user@example.com",

  subject: "Test alert",

  text: "TracePoint notification",

  signal: new AbortController().signal,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Email transport", () => {
  it("sends a request with an idempotency key", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 200,
      })
    );

    vi.stubGlobal("fetch", mockFetch);

    const send = createResendTransport(
      "test-api-key",
      "TracePoint <alerts@example.com>"
    );

    await send(message);

    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.resend.com/emails",

      expect.objectContaining({
        method: "POST",

        redirect: "error",

        headers: expect.objectContaining({
          "Idempotency-Key":
            "tracepoint/test-notification",
        }),
      })
    );
  });

  it.each([429, 500, 503])(
    "retries temporary HTTP %s failures",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(null, { status })
        )
      );

      const send = createResendTransport(
        "test-key",
        "alerts@example.com"
      );

      await expect(
        send(message)
      ).rejects.toMatchObject({
        retryable: true,
      });
    }
  );

  it.each([400, 401, 403])(
    "does not retry permanent HTTP %s failures",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(null, { status })
        )
      );

      const send = createResendTransport(
        "test-key",
        "alerts@example.com"
      );

      await expect(
        send(message)
      ).rejects.toMatchObject({
        retryable: false,
      });
    }
  );

  it("handles network failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(
        new Error("Network unavailable")
      )
    );

    const send = createResendTransport(
      "test-key",
      "alerts@example.com"
    );

    await expect(
      send(message)
    ).rejects.toMatchObject({
      retryable: true,
    });
  });

  it("rejects missing provider configuration", () => {
    expect(() =>
      createResendTransport(
        "",
        "alerts@example.com"
      )
    ).toThrow(
      "Email provider configuration is missing"
    );
  });
});