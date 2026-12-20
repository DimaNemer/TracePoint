import {
  describe,
  expect,
  it,
  vi,
  beforeEach,
  afterEach,
} from "vitest";

import { EventEmitter } from "node:events";
import { request } from "node:https";

import {
  executeHttpCheck,
} from "../../lib/monitoring/http-executor";

import {
  resolveDestination,
} from "../../lib/monitoring/resolve-destination";

import {
  UnsafeUrlError,
} from "../../lib/security/ssrf";

import {
  REQUEST_TIMEOUT_MS,
} from "../../lib/monitoring/constants";

import {
  MonitoringCancelledError,
} from "../../lib/monitoring/cancellation";

vi.mock("node:https", () => ({
  request: vi.fn(),
}));

vi.mock(
  "../../lib/monitoring/resolve-destination",
  () => ({
    resolveDestination: vi.fn(),
  })
);

const mockedRequest = vi.mocked(request);

const mockedResolve = vi.mocked(
  resolveDestination
);

const baseInput = {
  url: "https://example.com/health",
  method: "GET" as const,
  expectedStatuses: [200],
};

type MockResponse = EventEmitter & {
  statusCode: number;
  destroy: ReturnType<typeof vi.fn>;
};
function createMockRequest(
  autoClose = true
) {
  let closed = false;

  const req = Object.assign(
    new EventEmitter(),
    {
      end: vi.fn(),

      destroy: vi.fn(() => {
        if (autoClose) {
          queueMicrotask(() => {
            req.close();
          });
        }

        return req;
      }),

      close() {
        if (closed) return;

        closed = true;

        req.emit("close");
      },
    }
  );

  return req;
}
class MockSocket extends EventEmitter {
  closed = false;

  close() {
    if (this.closed) return;

    this.closed = true;

    this.emit("close", false);
  }
}
function mockHttpResponse(
  statusCode: number,
  autoClose = true
) {
  const response = Object.assign(
    new EventEmitter(),
    {
      statusCode,
      destroy: vi.fn(),
    }
  );

const req = createMockRequest(autoClose);
  mockedRequest.mockImplementation(
    (...args: unknown[]) => {
      const callback = args[2] as (
        response: MockResponse
      ) => void;

      req.end.mockImplementation(() => {
        queueMicrotask(() => callback(response));
      });

      return req as unknown as ReturnType<
        typeof request
      >;
    }
  );

  return { req, response };
}

function mockNetworkFailure(
  code: string,
  autoClose = true
) {
const req = createMockRequest(autoClose);

  mockedRequest.mockImplementation(() => {
    req.end.mockImplementation(() => {
      queueMicrotask(() => {
        req.emit(
          "error",
          Object.assign(new Error("Test error"), {
            code,
          })
        );
      });
    });

    return req as unknown as ReturnType<
      typeof request
    >;
  });

  return req;
}

describe("executeHttpCheck", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    mockedResolve.mockResolvedValue({
      url: new URL(baseInput.url),
      address: "8.8.8.8",
      family: 4,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns HEALTHY for an expected HTTP response", async () => {
    mockHttpResponse(200);

    const result = await executeHttpCheck(baseInput);

    expect(result).toMatchObject({
      outcome: "HTTP_RESPONSE",
      health: "HEALTHY",
      httpStatus: 200,
      errorCode: null,
    });

    expect(result.responseTimeMs)
      .toBeGreaterThanOrEqual(0);
  });

  it("returns UNHEALTHY for HTTP 500", async () => {
    mockHttpResponse(500);

    const result = await executeHttpCheck(baseInput);

    expect(result).toMatchObject({
      outcome: "HTTP_RESPONSE",
      health: "UNHEALTHY",
      httpStatus: 500,
      errorCode: null,
    });
  });

  it("supports custom expected statuses", async () => {
    mockHttpResponse(401);

    const result = await executeHttpCheck({
      ...baseInput,
      expectedStatuses: [200, 401],
    });

    expect(result.health).toBe("HEALTHY");
    expect(result.httpStatus).toBe(401);
  });

  it("handles connection refusal", async () => {
    mockNetworkFailure("ECONNREFUSED");

    const result = await executeHttpCheck(baseInput);

    expect(result).toMatchObject({
      outcome: "NETWORK_ERROR",
      health: "UNHEALTHY",
      httpStatus: null,
      errorCode: "CONNECTION_REFUSED",
    });
  });

  it("handles connection reset", async () => {
    mockNetworkFailure("ECONNRESET");

    const result = await executeHttpCheck(baseInput);

    expect(result).toMatchObject({
      outcome: "NETWORK_ERROR",
      errorCode: "CONNECTION_RESET",
      httpStatus: null,
    });
  });

  it("handles DNS failures", async () => {
    mockedResolve.mockRejectedValue(
      Object.assign(new Error("DNS failed"), {
        code: "ENOTFOUND",
      })
    );

    const result = await executeHttpCheck(baseInput);

    expect(result).toMatchObject({
      outcome: "NETWORK_ERROR",
      errorCode: "DNS_FAILURE",
    });

    expect(mockedRequest).not.toHaveBeenCalled();
  });

  it("blocks unsafe destinations", async () => {
    mockedResolve.mockRejectedValue(
      new UnsafeUrlError("Unsafe destination")
    );

    await expect(
      executeHttpCheck(baseInput)
    ).rejects.toThrow(UnsafeUrlError);

    expect(mockedRequest).not.toHaveBeenCalled();
  });

  it("does not follow HTTP redirects", async () => {
    mockHttpResponse(301);

    const result = await executeHttpCheck(baseInput);

    expect(result.httpStatus).toBe(301);
    expect(result.health).toBe("UNHEALTHY");

    expect(mockedRequest).toHaveBeenCalledTimes(1);
  });

  it("does not retry failed requests", async () => {
    mockNetworkFailure("ECONNRESET");

    await executeHttpCheck(baseInput);

    expect(mockedRequest).toHaveBeenCalledTimes(1);
  });

  it("destroys the response without reading its body", async () => {
    const { response } = mockHttpResponse(200);

    await executeHttpCheck(baseInput);

    expect(response.destroy).toHaveBeenCalledTimes(1);
  });

  it("uses pinned DNS and TLS verification", async () => {
    mockHttpResponse(200);

    await executeHttpCheck(baseInput);

    expect(mockedRequest).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({
        lookup: expect.any(Function),
        family: 4,
        rejectUnauthorized: true,
        agent: false,
      }),
      expect.any(Function)
    );
  });

  it("serializes JSON request bodies", async () => {
    const { req } = mockHttpResponse(201);

    await executeHttpCheck({
      ...baseInput,
      method: "POST",
      expectedStatuses: [201],
      body: {
        message: "TracePoint test",
      },
    });

    expect(req.end).toHaveBeenCalledWith(
      JSON.stringify({
        message: "TracePoint test",
      })
    );
  });

  it("aborts requests when the deadline is exceeded", async () => {
    vi.useFakeTimers();

   const req = createMockRequest();

    mockedRequest.mockReturnValue(
      req as unknown as ReturnType<typeof request>
    );

    const pending = executeHttpCheck(baseInput);

    await vi.advanceTimersByTimeAsync(
      REQUEST_TIMEOUT_MS
    );

    const result = await pending;

    expect(result).toMatchObject({
      outcome: "TIMEOUT",
      health: "UNHEALTHY",
      httpStatus: null,
      errorCode: "REQUEST_TIMEOUT",
    });

    const options = mockedRequest.mock.calls[0][1] as {
      signal: AbortSignal;
    };

    expect(options.signal.aborted).toBe(true);
  });

  it("does not start HTTPS after a DNS timeout", async () => {
    vi.useFakeTimers();

    mockedResolve.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({
              url: new URL(baseInput.url),
              address: "8.8.8.8",
              family: 4,
            });
          }, REQUEST_TIMEOUT_MS + 1000);
        })
    );

    const pending = executeHttpCheck(baseInput);

    await vi.advanceTimersByTimeAsync(
      REQUEST_TIMEOUT_MS
    );

    const result = await pending;

    expect(result.outcome).toBe("TIMEOUT");

    await vi.advanceTimersByTimeAsync(1000);

    expect(mockedRequest).not.toHaveBeenCalled();
  });
    // Test 15: Already cancelled

  it("rejects an already cancelled operation", async () => {
    const controller = new AbortController();

    controller.abort();

    await expect(
      executeHttpCheck(
        baseInput,
        controller.signal
      )
    ).rejects.toThrow(MonitoringCancelledError);

    expect(mockedResolve)
      .not.toHaveBeenCalled();

    expect(mockedRequest)
      .not.toHaveBeenCalled();
  });

  // Test 16: Cancellation during DNS resolution

  it("cancels while waiting for DNS resolution", async () => {
    const controller = new AbortController();

    mockedResolve.mockImplementation(
      () => new Promise(() => {})
    );

    const pending = executeHttpCheck(
      baseInput,
      controller.signal
    );

    const assertion = expect(
      pending
    ).rejects.toThrow(MonitoringCancelledError);

    controller.abort();

    await assertion;

    expect(mockedResolve)
      .toHaveBeenCalledTimes(1);

    expect(mockedRequest)
      .not.toHaveBeenCalled();
  });

  // Test 17: DNS finishes after cancellation

  it("does not dispatch HTTPS when DNS finishes after cancellation", async () => {
    vi.useFakeTimers();

    const controller = new AbortController();

    mockedResolve.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({
              url: new URL(baseInput.url),
              address: "8.8.8.8",
              family: 4,
            });
          }, 5000);
        })
    );

    const pending = executeHttpCheck(
      baseInput,
      controller.signal
    );

    const assertion = expect(
      pending
    ).rejects.toThrow(MonitoringCancelledError);

    controller.abort();

    await assertion;

    await vi.advanceTimersByTimeAsync(5000);

    expect(mockedRequest)
      .not.toHaveBeenCalled();
  });

  // Test 18: Cancellation during HTTPS execution

  it("cancels an ongoing HTTPS operation", async () => {
    const controller = new AbortController();

  const req = createMockRequest();

    mockedRequest.mockReturnValue(
      req as unknown as ReturnType<typeof request>
    );

    const pending = executeHttpCheck(
      baseInput,
      controller.signal
    );

    const assertion = expect(
      pending
    ).rejects.toThrow(MonitoringCancelledError);

    await vi.waitFor(() => {
      expect(mockedRequest)
        .toHaveBeenCalledTimes(1);
    });

    controller.abort();

    await assertion;

    const options = mockedRequest.mock.calls[0][1] as {
      signal: AbortSignal;
    };

    expect(options.signal.aborted).toBe(true);
  });

  // Test 19: External cancellation before timeout

  it("does not classify worker cancellation as a timeout", async () => {
    vi.useFakeTimers();

    const controller = new AbortController();

    mockedResolve.mockImplementation(
      () => new Promise(() => {})
    );

    const pending = executeHttpCheck(
      baseInput,
      controller.signal
    );

    const assertion = expect(
      pending
    ).rejects.toThrow(MonitoringCancelledError);

    await vi.advanceTimersByTimeAsync(2000);

    controller.abort();

    await assertion;

    expect(mockedRequest)
      .not.toHaveBeenCalled();

    expect(vi.getTimerCount()).toBe(0);
  });

  // Test 20: Timeout with an active worker signal

  it("returns a timeout when the worker signal remains active", async () => {
    vi.useFakeTimers();

    const controller = new AbortController();

    mockedResolve.mockImplementation(
      () => new Promise(() => {})
    );

    const pending = executeHttpCheck(
      baseInput,
      controller.signal
    );

    await vi.advanceTimersByTimeAsync(
      REQUEST_TIMEOUT_MS
    );

    const result = await pending;

    expect(result).toMatchObject({
      outcome: "TIMEOUT",
      health: "UNHEALTHY",
      httpStatus: null,
      errorCode: "REQUEST_TIMEOUT",
    });

    expect(controller.signal.aborted)
      .toBe(false);
  });

  // Test 21: Successful request with worker signal

  it("supports successful execution with an active worker signal", async () => {
    const controller = new AbortController();

    mockHttpResponse(200);

    const result = await executeHttpCheck(
      baseInput,
      controller.signal
    );

    expect(result).toMatchObject({
      outcome: "HTTP_RESPONSE",
      health: "HEALTHY",
      httpStatus: 200,
      errorCode: null,
    });

    expect(controller.signal.aborted)
      .toBe(false);
  });

  // Test 22: Timer cleanup after success

  it("clears the timeout after successful execution", async () => {
    vi.useFakeTimers();

    mockHttpResponse(200);

    await executeHttpCheck(baseInput);

    expect(vi.getTimerCount()).toBe(0);
  });

  // Test 23: Timer cleanup after network failure

  it("clears the timeout after a network failure", async () => {
    vi.useFakeTimers();

    mockNetworkFailure("ECONNREFUSED");

    const result = await executeHttpCheck(
      baseInput
    );

    expect(result.outcome).toBe("NETWORK_ERROR");

    expect(vi.getTimerCount()).toBe(0);
  });
  it("waits for request closure after a successful response", async () => {
  const { req } = mockHttpResponse(
    200,
    false
  );

  let settled = false;

  const pending = executeHttpCheck(
    baseInput
  ).then((result) => {
    settled = true;

    return result;
  });

  await vi.waitFor(() => {
    expect(req.destroy)
      .toHaveBeenCalled();
  });

  expect(settled).toBe(false);

  req.close();

  const result = await pending;

  expect(settled).toBe(true);

  expect(result).toMatchObject({
    outcome: "HTTP_RESPONSE",
    health: "HEALTHY",
    httpStatus: 200,
  });
});
it("waits for request closure after HTTP 500", async () => {
  const { req } = mockHttpResponse(
    500,
    false
  );

  let settled = false;

  const pending = executeHttpCheck(
    baseInput
  ).then((result) => {
    settled = true;

    return result;
  });

  await vi.waitFor(() => {
    expect(req.destroy)
      .toHaveBeenCalled();
  });

  expect(settled).toBe(false);

  req.close();

  const result = await pending;

  expect(result).toMatchObject({
    outcome: "HTTP_RESPONSE",
    health: "UNHEALTHY",
    httpStatus: 500,
  });
});

it("waits for request closure after a network failure", async () => {
  const req = mockNetworkFailure(
    "ECONNRESET",
    false
  );

  let settled = false;

  const pending = executeHttpCheck(
    baseInput
  ).then((result) => {
    settled = true;

    return result;
  });

  await vi.waitFor(() => {
    expect(req.destroy)
      .toHaveBeenCalled();
  });

  expect(settled).toBe(false);

  req.close();

  const result = await pending;

  expect(result).toMatchObject({
    outcome: "NETWORK_ERROR",
    health: "UNHEALTHY",
    errorCode: "CONNECTION_RESET",
  });
});
it("waits for request closure after a timeout", async () => {
  vi.useFakeTimers();

  const req = createMockRequest(false);

  mockedRequest.mockReturnValue(
    req as unknown as ReturnType<
      typeof request
    >
  );

  let settled = false;

  const pending = executeHttpCheck(
    baseInput
  ).then((result) => {
    settled = true;

    return result;
  });

  await vi.advanceTimersByTimeAsync(
    REQUEST_TIMEOUT_MS
  );

  expect(req.destroy)
    .toHaveBeenCalled();

  expect(settled).toBe(false);

  req.close();

  const result = await pending;

  expect(result).toMatchObject({
    outcome: "TIMEOUT",
    health: "UNHEALTHY",
    errorCode: "REQUEST_TIMEOUT",
  });

  expect(vi.getTimerCount()).toBe(0);
});

it("waits for request closure before propagating cancellation", async () => {
  const controller = new AbortController();

  const req = createMockRequest(false);

  mockedRequest.mockReturnValue(
    req as unknown as ReturnType<
      typeof request
    >
  );

  let settled = false;

  const pending = executeHttpCheck(
    baseInput,
    controller.signal
  ).finally(() => {
    settled = true;
  });

  const assertion = expect(
    pending
  ).rejects.toThrow(
    MonitoringCancelledError
  );

  await vi.waitFor(() => {
    expect(req.end)
      .toHaveBeenCalled();
  });

  controller.abort();

  await vi.waitFor(() => {
    expect(req.destroy)
      .toHaveBeenCalled();
  });

  expect(settled).toBe(false);

  req.close();

  await assertion;

  expect(settled).toBe(true);
});

it("handles request closure without an HTTP response", async () => {
  const req = createMockRequest(false);

  mockedRequest.mockReturnValue(
    req as unknown as ReturnType<
      typeof request
    >
  );

  const pending = executeHttpCheck(
    baseInput
  );

  await vi.waitFor(() => {
    expect(req.end)
      .toHaveBeenCalled();
  });

  req.close();

  const result = await pending;

  expect(result).toMatchObject({
    outcome: "NETWORK_ERROR",
    health: "UNHEALTHY",
    httpStatus: null,
  });

  expect(req.destroy)
    .toHaveBeenCalled();
});

it("waits for socket closure after request closure", async () => {
  const req = createMockRequest(false);

  const socket = new MockSocket();

  mockedRequest.mockImplementation(
    (...args: unknown[]) => {
      const callback = args[2] as (
        response: MockResponse
      ) => void;

      req.end.mockImplementation(() => {
        req.emit("socket", socket);

        queueMicrotask(() => {
          callback(
            Object.assign(
              new EventEmitter(),
              {
                statusCode: 200,
                destroy: vi.fn(),
              }
            )
          );
        });
      });

      return req as unknown as ReturnType<
        typeof request
      >;
    }
  );

  let settled = false;

  const pending = executeHttpCheck(
    baseInput
  ).then((result) => {
    settled = true;

    return result;
  });

  await vi.waitFor(() => {
    expect(req.destroy)
      .toHaveBeenCalled();
  });

  req.close();

  await Promise.resolve();

  expect(settled).toBe(false);

  socket.close();

  const result = await pending;

  expect(settled).toBe(true);

  expect(result).toMatchObject({
    outcome: "HTTP_RESPONSE",
    health: "HEALTHY",
    httpStatus: 200,
  });
});

//test 31
it("waits for socket closure during worker cancellation", async () => {
  const controller = new AbortController();

  const req = createMockRequest(false);

  const socket = new MockSocket();

  req.end.mockImplementation(() => {
    req.emit("socket", socket);
  });

  mockedRequest.mockReturnValue(
    req as unknown as ReturnType<
      typeof request
    >
  );

  let settled = false;

  const pending = executeHttpCheck(
    baseInput,
    controller.signal
  ).finally(() => {
    settled = true;
  });

  const assertion = expect(
    pending
  ).rejects.toThrow(
    MonitoringCancelledError
  );

  await vi.waitFor(() => {
    expect(req.end)
      .toHaveBeenCalled();
  });

  controller.abort();

  await vi.waitFor(() => {
    expect(req.destroy)
      .toHaveBeenCalled();
  });

  req.close();

  await Promise.resolve();

  expect(settled).toBe(false);

  socket.close();

  await assertion;

  expect(settled).toBe(true);
});
});