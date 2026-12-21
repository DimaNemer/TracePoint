import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  createMonitor: vi.fn(),
  deleteMonitor: vi.fn(),
  changeMonitorStatus: vi.fn(),
  updateMonitor: vi.fn(),
}));

vi.mock("@/auth", () => ({
  auth: mocks.auth,
}));

vi.mock("@/lib/services/monitor.service", () => ({
  createMonitor: mocks.createMonitor,
  deleteMonitor: mocks.deleteMonitor,
  changeMonitorStatus: mocks.changeMonitorStatus,
  getMonitors: vi.fn(),
}));

vi.mock("@/lib/services/monitor-edit.service", () => ({
  updateMonitor: mocks.updateMonitor,
}));

import { POST as createMonitor } from "../../app/api/monitors/route";
import {
  DELETE as deleteMonitor,
  PATCH as updateMonitor,
} from "../../app/api/monitors/[id]/route";
import { POST as pauseMonitor } from "../../app/api/monitors/[id]/pause/route";
import { POST as resumeMonitor } from "../../app/api/monitors/[id]/resume/route";
import { validateRequestOrigin } from "../../lib/api/origin";

const routeContext = {
  params: Promise.resolve({ id: "monitor-id" }),
};

const handlers = [
  {
    name: "POST /api/monitors",
    invoke: (request: Request) => createMonitor(request),
    expectedStatus: 201,
  },
  {
    name: "PATCH /api/monitors/[id]",
    invoke: (request: Request) =>
      updateMonitor(request, routeContext),
    expectedStatus: 200,
  },
  {
    name: "DELETE /api/monitors/[id]",
    invoke: (request: Request) =>
      deleteMonitor(request, routeContext),
    expectedStatus: 200,
  },
  {
    name: "POST /api/monitors/[id]/pause",
    invoke: (request: Request) =>
      pauseMonitor(request, routeContext),
    expectedStatus: 200,
  },
  {
    name: "POST /api/monitors/[id]/resume",
    invoke: (request: Request) =>
      resumeMonitor(request, routeContext),
    expectedStatus: 200,
  },
];

function makeRequest(
  method: string,
  origin: string | null,
  body = "{",
) {
  const headers = new Headers();

  if (origin !== null) {
    headers.set("origin", origin);
  }

  if (method === "PATCH" || method === "POST") {
    headers.set("content-type", "application/json");
  }

  return new Request(
    "https://internal-service.example.test/api/monitors/monitor-id",
    {
      method,
      headers,
      body:
        method === "PATCH" ||
        method === "POST" ||
        method === "DELETE"
          ? body
          : undefined,
    }
  );
}

function methodFor(name: string) {
  return name.startsWith("PATCH")
    ? "PATCH"
    : name.startsWith("DELETE")
      ? "DELETE"
      : "POST";
}

function resetServiceMocks() {
  mocks.createMonitor.mockResolvedValue({ id: "created" });
  mocks.deleteMonitor.mockResolvedValue({ deleted: true });
  mocks.changeMonitorStatus.mockResolvedValue({ id: "updated" });
  mocks.updateMonitor.mockResolvedValue({ id: "updated" });
}

describe("monitor mutation origin validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv(
      "AUTH_URL",
      "https://app.example.test/api/auth"
    );
    vi.stubEnv("NEXTAUTH_URL", "");
    mocks.auth.mockResolvedValue({
      user: { id: "user-id" },
    });
    resetServiceMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  for (const handler of handlers) {
    describe(handler.name, () => {
      it("accepts a configured same-origin request", async () => {
        const request = makeRequest(
          methodFor(handler.name),
          "https://app.example.test",
          "{}"
        );

        const response = await handler.invoke(request);

        expect(response.status).toBe(handler.expectedStatus);
        expect(mocks.auth).toHaveBeenCalledOnce();
      });

      it.each([
        ["cross-origin", "https://attacker.example.test"],
        ["null", "null"],
        ["malformed", "not-an-origin"],
        ["non-origin URL", "https://app.example.test/path"],
      ])("rejects a %s Origin", async (_caseName, origin) => {
        const request = makeRequest(
          methodFor(handler.name),
          origin
        );

        const response = await handler.invoke(request);

        expect(response.status).toBe(403);
        expect(await response.json()).toMatchObject({
          error: {
            code: "FORBIDDEN_ORIGIN",
            message: "Request origin is not allowed",
          },
        });
        expect(mocks.createMonitor).not.toHaveBeenCalled();
        expect(mocks.updateMonitor).not.toHaveBeenCalled();
        expect(mocks.deleteMonitor).not.toHaveBeenCalled();
        expect(mocks.changeMonitorStatus).not.toHaveBeenCalled();
      });

      it("rejects a missing Origin", async () => {
        const request = makeRequest(
          methodFor(handler.name),
          null
        );

        const response = await handler.invoke(request);

        expect(response.status).toBe(403);
        expect(await response.json()).toMatchObject({
          error: {
            code: "FORBIDDEN_ORIGIN",
          },
        });
        expect(mocks.createMonitor).not.toHaveBeenCalled();
        expect(mocks.updateMonitor).not.toHaveBeenCalled();
        expect(mocks.deleteMonitor).not.toHaveBeenCalled();
        expect(mocks.changeMonitorStatus).not.toHaveBeenCalled();
      });

      it("returns unauthorized before validating Origin", async () => {
        mocks.auth.mockResolvedValueOnce(null);
        const request = makeRequest(
          methodFor(handler.name),
          null
        );

        const response = await handler.invoke(request);

        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({
          error: {
            code: "UNAUTHORIZED",
          },
        });
        expect(mocks.auth).toHaveBeenCalledOnce();
        expect(mocks.createMonitor).not.toHaveBeenCalled();
        expect(mocks.updateMonitor).not.toHaveBeenCalled();
        expect(mocks.deleteMonitor).not.toHaveBeenCalled();
        expect(mocks.changeMonitorStatus).not.toHaveBeenCalled();
      });
    });
  }
});

describe("request origin fallback", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses the request URL when no application URL is configured", () => {
    vi.stubEnv("AUTH_URL", "");
    vi.stubEnv("NEXTAUTH_URL", "");

    const request = new Request(
      "https://internal-service.example.test/api/monitors",
      {
        headers: {
          origin: "https://internal-service.example.test",
        },
      }
    );

    expect(validateRequestOrigin(request)).toBeNull();
  });

  it("does not trust forwarded headers as the application origin", async () => {
    vi.stubEnv("AUTH_URL", "");
    vi.stubEnv("NEXTAUTH_URL", "");

    const request = new Request(
      "https://internal-service.example.test/api/monitors",
      {
        headers: {
          origin: "https://app.example.test",
          "x-forwarded-host": "app.example.test",
          "x-forwarded-proto": "https",
        },
      }
    );

    const response = validateRequestOrigin(request);

    expect(response?.status).toBe(403);
    expect(await response?.json()).toMatchObject({
      error: {
        code: "FORBIDDEN_ORIGIN",
      },
    });
  });
});
