import {
  describe,
  expect,
  it,
} from "vitest";

import {
  updateMonitorSchema,
} from "../../lib/validation/monitor";

const input = {
  settingsVersion: 1,

  name: "Updated API",

  method: "GET",

  expectedStatuses: [200],

  emailNotificationsEnabled: true,

  headersUpdate: {
    action: "keep",
  },

  bodyUpdate: {
    action: "keep",
  },
};

describe("Monitor edit validation", () => {
  it("accepts valid configuration", () => {
    expect(
      updateMonitorSchema.safeParse(input)
        .success
    ).toBe(true);
  });

  it("allows preserving the existing URL", () => {
    const result =
      updateMonitorSchema.parse(input);

    expect(result.url).toBeUndefined();
  });

  it("rejects an invalid settings revision", () => {
    expect(
      updateMonitorSchema.safeParse({
        ...input,
        settingsVersion: 0,
      }).success
    ).toBe(false);
  });

  it("rejects non-HTTPS endpoints", () => {
    expect(
      updateMonitorSchema.safeParse({
        ...input,
        url: "http://example.com",
      }).success
    ).toBe(false);
  });

  it("accepts replacing custom headers", () => {
    expect(
      updateMonitorSchema.safeParse({
        ...input,

        headersUpdate: {
          action: "replace",

          value: {
            Authorization: "Bearer test-token",
          },
        },
      }).success
    ).toBe(true);
  });

  it("rejects restricted headers", () => {
    expect(
      updateMonitorSchema.safeParse({
        ...input,

        headersUpdate: {
          action: "replace",

          value: {
            Host: "example.com",
          },
        },
      }).success
    ).toBe(false);
  });

  it("accepts removing stored secrets", () => {
    expect(
      updateMonitorSchema.safeParse({
        ...input,

        headersUpdate: {
          action: "clear",
        },

        bodyUpdate: {
          action: "clear",
        },
      }).success
    ).toBe(true);
  });

  it("rejects a body replacement for GET", () => {
    expect(
      updateMonitorSchema.safeParse({
        ...input,

        bodyUpdate: {
          action: "replace",

          value: {
            message: "test",
          },
        },
      }).success
    ).toBe(false);
  });

  it("accepts a body replacement for POST", () => {
    expect(
      updateMonitorSchema.safeParse({
        ...input,

        method: "POST",

        bodyUpdate: {
          action: "replace",

          value: {
            message: "test",
          },
        },
      }).success
    ).toBe(true);
  });

  it("rejects unexpected properties", () => {
    expect(
      updateMonitorSchema.safeParse({
        ...input,

        ownerId: "another-user",
      }).success
    ).toBe(false);
  });
});