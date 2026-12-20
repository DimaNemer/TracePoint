import mongoose from "mongoose";

import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from "vitest";

import {
  connectDatabase,
} from "../../../lib/database/connection";

import {
  connectDatabaseWithRetry,
} from "../../../lib/database/connect-with-retry";

import {
  abortableDelay,
} from "../../../lib/monitoring/abortable-delay";

import {
  MonitoringCancelledError,
} from "../../../lib/monitoring/cancellation";

vi.mock("../../../lib/database/connection", () => ({
  connectDatabase: vi.fn(),
}));

vi.mock("../../../lib/monitoring/abortable-delay", () => ({
  abortableDelay: vi.fn(),
}));

const connectMock = vi.mocked(connectDatabase);

const delayMock = vi.mocked(abortableDelay);

function createNetworkError(): Error {
  const error = new Error("Connection interrupted");

  error.name = "MongoNetworkError";

  return error;
}

describe("Database connection retries", () => {
  let controller: AbortController;

  beforeEach(() => {
    vi.resetAllMocks();

    controller = new AbortController();

    connectMock.mockResolvedValue(mongoose);

    delayMock.mockResolvedValue(undefined);

    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("connects successfully on the first attempt", async () => {
    const result = await connectDatabaseWithRetry({
      signal: controller.signal,
    });

    expect(result).toBe(mongoose);
    expect(connectMock).toHaveBeenCalledTimes(1);
    expect(delayMock).not.toHaveBeenCalled();
  });

  it("retries a temporary connection failure", async () => {
    connectMock.mockRejectedValueOnce(
      createNetworkError()
    );

    const result = await connectDatabaseWithRetry({
      signal: controller.signal,
    });

    expect(result).toBe(mongoose);
    expect(connectMock).toHaveBeenCalledTimes(2);
    expect(delayMock).toHaveBeenCalledTimes(1);
  });

  it("recovers after multiple temporary failures", async () => {
    connectMock
      .mockRejectedValueOnce(createNetworkError())
      .mockRejectedValueOnce(createNetworkError());

    await connectDatabaseWithRetry({
      signal: controller.signal,
    });

    expect(connectMock).toHaveBeenCalledTimes(3);
    expect(delayMock).toHaveBeenCalledTimes(2);
  });

  it("uses the default maximum of five attempts", async () => {
    const error = createNetworkError();

    connectMock.mockRejectedValue(error);

    await expect(
      connectDatabaseWithRetry({
        signal: controller.signal,
      })
    ).rejects.toBe(error);

    expect(connectMock).toHaveBeenCalledTimes(5);
    expect(delayMock).toHaveBeenCalledTimes(4);
  });

  it("supports a custom attempt limit", async () => {
    connectMock.mockRejectedValue(
      createNetworkError()
    );

    await expect(
      connectDatabaseWithRetry({
        signal: controller.signal,
        maxAttempts: 2,
      })
    ).rejects.toThrow();

    expect(connectMock).toHaveBeenCalledTimes(2);
    expect(delayMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry permanent errors", async () => {
    const error = Object.assign(
      new Error("Authentication failed"),
      { code: 18 }
    );

    connectMock.mockRejectedValue(error);

    await expect(
      connectDatabaseWithRetry({
        signal: controller.signal,
      })
    ).rejects.toBe(error);

    expect(connectMock).toHaveBeenCalledTimes(1);
    expect(delayMock).not.toHaveBeenCalled();
  });

  it("does not retry unknown errors", async () => {
    const error = new Error("Unexpected failure");

    connectMock.mockRejectedValue(error);

    await expect(
      connectDatabaseWithRetry({
        signal: controller.signal,
      })
    ).rejects.toBe(error);

    expect(connectMock).toHaveBeenCalledTimes(1);
    expect(delayMock).not.toHaveBeenCalled();
  });

  it("stops retrying when a permanent error occurs", async () => {
    const permanentError = Object.assign(
      new Error("Authentication failed"),
      { code: 18 }
    );

    connectMock
      .mockRejectedValueOnce(createNetworkError())
      .mockRejectedValueOnce(permanentError);

    await expect(
      connectDatabaseWithRetry({
        signal: controller.signal,
      })
    ).rejects.toBe(permanentError);

    expect(connectMock).toHaveBeenCalledTimes(2);
    expect(delayMock).toHaveBeenCalledTimes(1);
  });

  it("does not connect if already cancelled", async () => {
    controller.abort();

    await expect(
      connectDatabaseWithRetry({
        signal: controller.signal,
      })
    ).rejects.toBeInstanceOf(MonitoringCancelledError);

    expect(connectMock).not.toHaveBeenCalled();
  });

  it("stops when cancelled during backoff", async () => {
    connectMock.mockRejectedValue(
      createNetworkError()
    );

    delayMock.mockImplementationOnce(async () => {
      controller.abort();

      throw new MonitoringCancelledError();
    });

    await expect(
      connectDatabaseWithRetry({
        signal: controller.signal,
      })
    ).rejects.toBeInstanceOf(MonitoringCancelledError);

    expect(connectMock).toHaveBeenCalledTimes(1);
  });

  it("stops when cancelled during connection", async () => {
    connectMock.mockImplementationOnce(async () => {
      controller.abort();

      return mongoose;
    });

    await expect(
      connectDatabaseWithRetry({
        signal: controller.signal,
      })
    ).rejects.toBeInstanceOf(MonitoringCancelledError);

    expect(delayMock).not.toHaveBeenCalled();
  });

  it("does not retry a failed connection after cancellation", async () => {
    connectMock.mockImplementationOnce(async () => {
      controller.abort();

      throw createNetworkError();
    });

    await expect(
      connectDatabaseWithRetry({
        signal: controller.signal,
      })
    ).rejects.toBeInstanceOf(MonitoringCancelledError);

    expect(delayMock).not.toHaveBeenCalled();
  });

  it("passes the correct backoff ranges and signal", async () => {
    connectMock
      .mockRejectedValueOnce(createNetworkError())
      .mockRejectedValueOnce(createNetworkError());

    await connectDatabaseWithRetry({
      signal: controller.signal,
    });

    const firstDelay = delayMock.mock.calls[0][0];
    const secondDelay = delayMock.mock.calls[1][0];

    expect(firstDelay).toBeGreaterThanOrEqual(500);
    expect(firstDelay).toBeLessThanOrEqual(1000);

    expect(secondDelay).toBeGreaterThanOrEqual(1000);
    expect(secondDelay).toBeLessThanOrEqual(2000);

    expect(delayMock.mock.calls[0][1]).toBe(
      controller.signal
    );
  });

  it.each([
    0,
    -1,
    1.5,
    11,
    NaN,
    Infinity,
  ])("rejects invalid attempt limit %s", async (maxAttempts) => {
    await expect(
      connectDatabaseWithRetry({
        signal: controller.signal,
        maxAttempts,
      })
    ).rejects.toThrow("Invalid maximum connection attempts");

    expect(connectMock).not.toHaveBeenCalled();
  });
});