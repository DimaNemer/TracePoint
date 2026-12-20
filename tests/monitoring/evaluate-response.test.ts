import { describe, expect, it } from "vitest";

import { evaluateResponse } from "../../lib/monitoring/evaluate-response";

describe("evaluateResponse", () => {
  const defaultStatuses = Array.from(
    { length: 100 },
    (_, index) => 200 + index
  );

  it("returns HEALTHY for HTTP 200", () => {
    expect(
      evaluateResponse(200, defaultStatuses)
    ).toBe("HEALTHY");
  });

  it("returns HEALTHY for HTTP 201", () => {
    expect(
      evaluateResponse(201, defaultStatuses)
    ).toBe("HEALTHY");
  });

  it("returns HEALTHY for HTTP 204", () => {
    expect(
      evaluateResponse(204, defaultStatuses)
    ).toBe("HEALTHY");
  });

  it("returns HEALTHY for HTTP 299", () => {
    expect(
      evaluateResponse(299, defaultStatuses)
    ).toBe("HEALTHY");
  });

  it("returns UNHEALTHY for HTTP 301", () => {
    expect(
      evaluateResponse(301, defaultStatuses)
    ).toBe("UNHEALTHY");
  });

  it("returns UNHEALTHY for HTTP 404", () => {
    expect(
      evaluateResponse(404, defaultStatuses)
    ).toBe("UNHEALTHY");
  });

  it("returns UNHEALTHY for HTTP 500", () => {
    expect(
      evaluateResponse(500, defaultStatuses)
    ).toBe("UNHEALTHY");
  });

  it("supports custom expected statuses", () => {
    expect(
      evaluateResponse(401, [200, 401])
    ).toBe("HEALTHY");
  });

  it("rejects a 2xx response when not expected", () => {
    expect(
      evaluateResponse(201, [200])
    ).toBe("UNHEALTHY");
  });

  it("returns UNHEALTHY for an empty expected list", () => {
    expect(
      evaluateResponse(200, [])
    ).toBe("UNHEALTHY");
  });
});