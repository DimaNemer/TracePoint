import { describe, it, expect } from "vitest";
import { createMonitorSchema } from "../../lib/validation/monitor";

describe("Monitor input validation", () => {
  const validInput = {
    name: "Production API",
    url: "https://api.example.com/health",
  };

  it("accepts valid monitor input", () => {
    const result = createMonitorSchema.safeParse(validInput);

    expect(result.success).toBe(true);
  });

  it("assigns default HTTP method", () => {
    const result = createMonitorSchema.parse(validInput);

    expect(result.method).toBe("GET");
  });

  it("assigns default 2xx expected statuses", () => {
    const result = createMonitorSchema.parse(validInput);

    expect(result.expectedStatuses).toHaveLength(100);
    expect(result.expectedStatuses[0]).toBe(200);
    expect(result.expectedStatuses[99]).toBe(299);
  });

  it("rejects an empty monitor name", () => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      name: "",
    });

    expect(result.success).toBe(false);
  });

  it("rejects invalid URLs", () => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      url: "invalid-url",
    });

    expect(result.success).toBe(false);
  });

  it("rejects HTTP URLs", () => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      url: "http://example.com",
    });

    expect(result.success).toBe(false);
  });

  it("rejects unsupported HTTP methods", () => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      method: "CONNECT",
    });

    expect(result.success).toBe(false);
  });

  it("rejects invalid expected statuses", () => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      expectedStatuses: [999],
    });

    expect(result.success).toBe(false);
  });

  it("accepts custom expected statuses", () => {
    const result = createMonitorSchema.parse({
      ...validInput,
      expectedStatuses: [200, 204],
    });

    expect(result.expectedStatuses).toEqual([200, 204]);
  });

  it("rejects unauthorized internal fields", () => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      ownerId: "another-user-id",
      status: "ACTIVE",
    });

    expect(result.success).toBe(false);
  });
});

describe("Monitor headers and body validation", () => {
  const validInput = {
    name: "Production API",
    url: "https://api.example.com/health",
  };

  it("accepts valid custom headers", () => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      headers: {
        Authorization: "Bearer test-token",
        Accept: "application/json",
      },
    });

    expect(result.success).toBe(true);
  });

  it.each([
    "Host",
    "Content-Length",
    "Transfer-Encoding",
    "Connection",
    "Upgrade",
  ])("rejects restricted header %s", (header) => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      headers: {
        [header]: "test-value",
      },
    });

    expect(result.success).toBe(false);
  });

  it("rejects invalid header names", () => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      headers: {
        "Invalid Header": "value",
      },
    });

    expect(result.success).toBe(false);
  });

  it("rejects header injection", () => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      headers: {
        Authorization: "token\r\nInjected: value",
      },
    });

    expect(result.success).toBe(false);
  });

  it("rejects duplicate header names", () => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      headers: {
        Authorization: "token-one",
        authorization: "token-two",
      },
    });

    expect(result.success).toBe(false);
  });

  it("rejects more than 20 headers", () => {
    const headers = Object.fromEntries(
      Array.from({ length: 21 }, (_, i) => [
        `X-Header-${i}`,
        "value",
      ])
    );

    const result = createMonitorSchema.safeParse({
      ...validInput,
      headers,
    });

    expect(result.success).toBe(false);
  });

  it("rejects oversized header values", () => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      headers: {
        Authorization: "a".repeat(4097),
      },
    });

    expect(result.success).toBe(false);
  });

  it.each(["POST", "PUT", "PATCH"])(
    "accepts JSON body for %s",
    (method) => {
      const result = createMonitorSchema.safeParse({
        ...validInput,
        method,
        body: {
          name: "Test User",
        },
      });

      expect(result.success).toBe(true);
    }
  );

  it.each(["GET", "HEAD", "DELETE"])(
    "rejects JSON body for %s",
    (method) => {
      const result = createMonitorSchema.safeParse({
        ...validInput,
        method,
        body: {
          name: "Test User",
        },
      });

      expect(result.success).toBe(false);
    }
  );

  it("rejects oversized JSON bodies", () => {
    const result = createMonitorSchema.safeParse({
      ...validInput,
      method: "POST",
      body: {
        data: "a".repeat(17000),
      },
    });

    expect(result.success).toBe(false);
  });
});

describe("Additional header protection", () => {
  const baseMonitor = {
    name: "Security test",
    url: "https://example.com",
    method: "GET",
  };

  it("rejects excessively long header names", () => {
    const result = createMonitorSchema.safeParse({
      ...baseMonitor,
      headers: {
        ["x".repeat(129)]: "test",
      },
    });

    expect(result.success).toBe(false);
  });

  it("rejects unsupported header characters", () => {
    const result = createMonitorSchema.safeParse({
      ...baseMonitor,
      headers: {
        "X-Test": "Hello 😊",
      },
    });

    expect(result.success).toBe(false);
  });

  it("rejects oversized combined headers", () => {
    const result = createMonitorSchema.safeParse({
      ...baseMonitor,
      headers: {
        "X-First": "a".repeat(3000),
        "X-Second": "b".repeat(3000),
        "X-Third": "c".repeat(3000),
      },
    });

    expect(result.success).toBe(false);
  });

  it("rejects proxy authentication headers", () => {
    const result = createMonitorSchema.safeParse({
      ...baseMonitor,
      headers: {
        "Proxy-Authenticate": "test",
      },
    });

    expect(result.success).toBe(false);
  });

  it("accepts normal custom headers", () => {
    const result = createMonitorSchema.safeParse({
      ...baseMonitor,
      headers: {
        Authorization: "Bearer test-token",
        Accept: "application/json",
      },
    });

    expect(result.success).toBe(true);
  });
});