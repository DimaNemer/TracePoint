import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createServer, type Server } from "node:https";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

import {
  executeHttpCheck,
} from "../../lib/monitoring/http-executor";

import {
  resolveDestination,
} from "../../lib/monitoring/resolve-destination";

import {
  REQUEST_TIMEOUT_MS,
  MAX_CONCURRENT_CHECKS,
} from "../../lib/monitoring/constants";

import {
  MonitoringCancelledError,
} from "../../lib/monitoring/cancellation";

// Mock destination resolution only.
// HTTPS requests remain real.
vi.mock(
  "../../lib/monitoring/resolve-destination",
  () => ({
    resolveDestination: vi.fn(),
  })
);

const mockedResolve = vi.mocked(resolveDestination);

let server: Server;
let port: number;
let connectionClosed = false;
const activeSockets = new Set<Duplex>();

let receivedRequests = 0;
let slowRequests = 0;

const certificate = readFileSync(
  "tests/fixtures/certs/server-cert.pem"
);

const privateKey = readFileSync(
  "tests/fixtures/certs/server-key.pem"
);

// Start the controlled HTTPS server.
beforeAll(async () => {
  server = createServer(
    {
      key: privateKey,
      cert: certificate,
    },
    (req, res) => {
      receivedRequests++;

      if (req.url === "/slow") {
        slowRequests++;

        const timer = setTimeout(() => {
          res.writeHead(200);
          res.end("Delayed response");
        }, 15000);

        res.once("close", () => {
          clearTimeout(timer);

          connectionClosed = true;
        });

        return;
      }

      if (req.url === "/reset") {
        req.socket.destroy();

        return;
      }

      if (req.url === "/error") {
        res.writeHead(500);
        res.end("Internal Server Error");

        return;
      }

      res.writeHead(200);
      res.end("OK");
    }
  );

  // Track real TCP connections.
  server.on("connection", (socket) => {
    activeSockets.add(socket);

    socket.once("close", () => {
      activeSockets.delete(socket);
    });
  });

  // Start listening on an available local port.
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  port = (server.address() as AddressInfo).port;

  // Redirect test destinations to the local HTTPS server.
  mockedResolve.mockImplementation(async (value) => {
    const url = new URL(value);

    url.hostname = "localhost";
    url.port = String(port);

    return {
      url,
      address: "127.0.0.1",
      family: 4,
    };
  });
});

// Clean up the server and remaining connections.
afterAll(async () => {
  if (server) {
    for (const socket of activeSockets) {
      socket.destroy();
    }

    server.closeAllConnections();

    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
});

// Wait until all server-side connections are closed.
async function expectNoActiveConnections() {
  await vi.waitFor(
    () => {
      expect(activeSockets.size).toBe(0);
    },
    {
      timeout: 3000,
      interval: 20,
    }
  );
}

describe("Controlled HTTPS integration", () => {
  // Test 1: Successful HTTPS response

  it("receives a real successful HTTPS response", async () => {
    const result = await executeHttpCheck({
      url: "https://example.com/health",
      method: "GET",
      expectedStatuses: [200],
    });

    expect(result.outcome).toBe("HTTP_RESPONSE");
    expect(result.health).toBe("HEALTHY");
    expect(result.httpStatus).toBe(200);
    expect(result.errorCode).toBeNull();
  });

  // Test 2: Request timeout

  it(
    "aborts a slow HTTPS request after the timeout",
    async () => {
      connectionClosed = false;

      const result = await executeHttpCheck({
        url: "https://example.com/slow",
        method: "GET",
        expectedStatuses: [200],
      });

      expect(result.outcome).toBe("TIMEOUT");
      expect(result.health).toBe("UNHEALTHY");
      expect(result.httpStatus).toBeNull();
      expect(result.errorCode).toBe("REQUEST_TIMEOUT");

      expect(result.responseTimeMs).toBeGreaterThanOrEqual(
        REQUEST_TIMEOUT_MS - 100
      );

      expect(result.responseTimeMs).toBeLessThan(
        REQUEST_TIMEOUT_MS + 2000
      );

      await vi.waitFor(() => {
        expect(connectionClosed).toBe(true);
      });
    },
    20000
  );

  // Test 3: Connection reset

  it("detects a real connection reset", async () => {
    const result = await executeHttpCheck({
      url: "https://example.com/reset",
      method: "GET",
      expectedStatuses: [200],
    });

    expect(result.outcome).toBe("NETWORK_ERROR");
    expect(result.health).toBe("UNHEALTHY");
    expect(result.errorCode).toBe("CONNECTION_RESET");
    expect(result.httpStatus).toBeNull();
  });

  // Test 4: Connection refusal

  it("detects a real connection refusal", async () => {
    const temporaryServer = createServer({
      key: privateKey,
      cert: certificate,
    });

    await new Promise<void>((resolve, reject) => {
      temporaryServer.once("error", reject);

      temporaryServer.listen(
        0,
        "127.0.0.1",
        resolve
      );
    });

    const closedPort = (
      temporaryServer.address() as AddressInfo
    ).port;

    await new Promise<void>((resolve, reject) => {
      temporaryServer.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });

    mockedResolve.mockResolvedValueOnce({
      url: new URL(`https://localhost:${closedPort}`),
      address: "127.0.0.1",
      family: 4,
    });

    const result = await executeHttpCheck({
      url: "https://example.com/refused",
      method: "GET",
      expectedStatuses: [200],
    });

    expect(result.outcome).toBe("NETWORK_ERROR");
    expect(result.health).toBe("UNHEALTHY");
    expect(result.errorCode).toBe("CONNECTION_REFUSED");
    expect(result.httpStatus).toBeNull();
  });

  // Test 5: Successful response closes the connection

  it("closes the real connection after HTTP 200", async () => {
    await expectNoActiveConnections();

    const result = await executeHttpCheck({
      url: "https://example.com/health",
      method: "GET",
      expectedStatuses: [200],
    });

    expect(result).toMatchObject({
      outcome: "HTTP_RESPONSE",
      health: "HEALTHY",
      httpStatus: 200,
      errorCode: null,
    });

    await expectNoActiveConnections();
  });

  // Test 6: Unhealthy response closes the connection

  it("closes the real connection after HTTP 500", async () => {
    await expectNoActiveConnections();

    const result = await executeHttpCheck({
      url: "https://example.com/error",
      method: "GET",
      expectedStatuses: [200],
    });

    expect(result).toMatchObject({
      outcome: "HTTP_RESPONSE",
      health: "UNHEALTHY",
      httpStatus: 500,
      errorCode: null,
    });

    await expectNoActiveConnections();
  });

  // Test 7: Timeout closes the real socket

  it(
    "closes the real socket after a request timeout",
    async () => {
      await expectNoActiveConnections();

      const previousSlowRequests = slowRequests;

      const result = await executeHttpCheck({
        url: "https://example.com/slow",
        method: "GET",
        expectedStatuses: [200],
      });

      expect(slowRequests).toBe(
        previousSlowRequests + 1
      );

      expect(result).toMatchObject({
        outcome: "TIMEOUT",
        health: "UNHEALTHY",
        httpStatus: null,
        errorCode: "REQUEST_TIMEOUT",
      });

      await expectNoActiveConnections();
    },
    20000
  );

  // Test 8: External worker cancellation

  it(
    "cancels a real HTTPS request and closes its socket",
    async () => {
      await expectNoActiveConnections();

      const controller = new AbortController();

      const previousSlowRequests = slowRequests;

      const pending = executeHttpCheck(
        {
          url: "https://example.com/slow",
          method: "GET",
          expectedStatuses: [200],
        },
        controller.signal
      );

      const settledOperation = Promise.allSettled([
        pending,
      ]);

      try {
        await vi.waitFor(
          () => {
            expect(slowRequests).toBe(
              previousSlowRequests + 1
            );

            expect(activeSockets.size).toBe(1);
          },
          {
            timeout: 3000,
            interval: 20,
          }
        );

        controller.abort();
      } finally {
        controller.abort();

        await settledOperation;
      }

      const [result] = await settledOperation;

      expect(result.status).toBe("rejected");

      if (result.status === "rejected") {
        expect(result.reason).toBeInstanceOf(
          MonitoringCancelledError
        );
      }

      await expectNoActiveConnections();
    },
    15000
  );

  // Test 9: Concurrent worker cancellation

  it(
    "closes all five concurrent connections after worker cancellation",
    async () => {
      await expectNoActiveConnections();

      const controller = new AbortController();

      const previousSlowRequests = slowRequests;

      const operations = Array.from(
        { length: MAX_CONCURRENT_CHECKS },
        () =>
          executeHttpCheck(
            {
              url: "https://example.com/slow",
              method: "GET",
              expectedStatuses: [200],
            },
            controller.signal
          )
      );

      const settledOperations =
        Promise.allSettled(operations);

      try {
        await vi.waitFor(
          () => {
            expect(slowRequests).toBe(
              previousSlowRequests +
                MAX_CONCURRENT_CHECKS
            );

            expect(activeSockets.size).toBe(
              MAX_CONCURRENT_CHECKS
            );
          },
          {
            timeout: 5000,
            interval: 20,
          }
        );

        controller.abort();
      } finally {
        controller.abort();

        await settledOperations;
      }

      const results = await settledOperations;

      expect(results).toHaveLength(
        MAX_CONCURRENT_CHECKS
      );

      for (const result of results) {
        expect(result.status).toBe("rejected");

        if (result.status === "rejected") {
          expect(result.reason).toBeInstanceOf(
            MonitoringCancelledError
          );
        }
      }

      await expectNoActiveConnections();
    },
    15000
  );

  // Test 10: Cancellation before dispatch

  it("does not contact the server when already cancelled", async () => {
    await expectNoActiveConnections();

    const controller = new AbortController();

    const previousRequests = receivedRequests;

    const previousResolutionCalls =
      mockedResolve.mock.calls.length;

    controller.abort();

    await expect(
      executeHttpCheck(
        {
          url: "https://example.com/health",
          method: "GET",
          expectedStatuses: [200],
        },
        controller.signal
      )
    ).rejects.toThrow(
      MonitoringCancelledError
    );

    expect(receivedRequests).toBe(
      previousRequests
    );

    expect(mockedResolve.mock.calls.length).toBe(
      previousResolutionCalls
    );

    expect(activeSockets.size).toBe(0);
  });
});