import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  createRequestCancellation,
  RequestTimeoutError,
} from "../../../lib/monitoring/request-cancellation";

import {
  MonitoringCancelledError,
} from "../../../lib/monitoring/cancellation";

import {
  REQUEST_TIMEOUT_MS,
} from "../../../lib/monitoring/constants";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("Request cancellation controller", () => {

  // Test 1

  it("creates an active cancellation signal", () => {
    const request = createRequestCancellation();

    expect(request.signal.aborted).toBe(false);

    expect(() =>
      request.throwIfAborted()
    ).not.toThrow();

    request.dispose();
  });

  // Test 2

  it("does not abort before the timeout", () => {
    const request = createRequestCancellation();

    vi.advanceTimersByTime(
      REQUEST_TIMEOUT_MS - 1
    );

    expect(request.signal.aborted).toBe(false);

    request.dispose();
  });

  // Test 3

  it("aborts at the request timeout boundary", () => {
    const request = createRequestCancellation();

    vi.advanceTimersByTime(
      REQUEST_TIMEOUT_MS
    );

    expect(request.signal.aborted).toBe(true);

    expect(() =>
      request.throwIfAborted()
    ).toThrow(RequestTimeoutError);

    request.dispose();
  });

  // Test 4

  it("supports external cancellation", () => {
    const controller = new AbortController();

    const request = createRequestCancellation(
      controller.signal
    );

    controller.abort();

    expect(request.signal.aborted).toBe(true);

    expect(() =>
      request.throwIfAborted()
    ).toThrow(MonitoringCancelledError);

    request.dispose();
  });

  // Test 5

  it("rejects an already aborted external signal", () => {
    const controller = new AbortController();

    controller.abort();

    expect(() =>
      createRequestCancellation(
        controller.signal
      )
    ).toThrow(MonitoringCancelledError);

    expect(vi.getTimerCount()).toBe(0);
  });

  // Test 6

  it("preserves external cancellation when it occurs first", () => {
    const controller = new AbortController();

    const request = createRequestCancellation(
      controller.signal
    );

    controller.abort();

    vi.advanceTimersByTime(
      REQUEST_TIMEOUT_MS
    );

    expect(() =>
      request.throwIfAborted()
    ).toThrow(MonitoringCancelledError);

    request.dispose();
  });

  // Test 7

  it("preserves timeout when it occurs first", () => {
    const controller = new AbortController();

    const request = createRequestCancellation(
      controller.signal
    );

    vi.advanceTimersByTime(
      REQUEST_TIMEOUT_MS
    );

    controller.abort();

    expect(() =>
      request.throwIfAborted()
    ).toThrow(RequestTimeoutError);

    request.dispose();
  });

  // Test 8

  it("clears the timeout during disposal", () => {
    const request = createRequestCancellation();

    expect(vi.getTimerCount()).toBe(1);

    request.dispose();

    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(
      REQUEST_TIMEOUT_MS
    );

    expect(request.signal.aborted).toBe(false);
  });

  // Test 9

  it("supports repeated disposal", () => {
    const request = createRequestCancellation();

    request.dispose();
    request.dispose();

    expect(vi.getTimerCount()).toBe(0);
  });

  // Test 10

  it("does not expose external cancellation reasons", () => {
    const controller = new AbortController();

    const request = createRequestCancellation(
      controller.signal
    );

    controller.abort(
      new Error("Sensitive worker information")
    );

    expect(() =>
      request.throwIfAborted()
    ).toThrow("Monitoring operation cancelled");

    request.dispose();
  });

  // Test 11

  it("keeps separate request cancellation controllers independent", () => {
    const firstController =
      new AbortController();

    const secondController =
      new AbortController();

    const firstRequest =
      createRequestCancellation(
        firstController.signal
      );

    const secondRequest =
      createRequestCancellation(
        secondController.signal
      );

    firstController.abort();

    expect(firstRequest.signal.aborted)
      .toBe(true);

    expect(secondRequest.signal.aborted)
      .toBe(false);

    firstRequest.dispose();
    secondRequest.dispose();
  });

  // Test 12

  it("cancels multiple requests sharing the same worker signal", () => {
    const controller = new AbortController();

    const requests = Array.from(
      { length: 5 },
      () =>
        createRequestCancellation(
          controller.signal
        )
    );

    controller.abort();

    for (const request of requests) {
      expect(request.signal.aborted)
        .toBe(true);

      expect(() =>
        request.throwIfAborted()
      ).toThrow(MonitoringCancelledError);

      request.dispose();
    }

    expect(vi.getTimerCount()).toBe(0);
  });
});