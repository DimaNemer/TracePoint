import {
  describe,
  expect,
  it,
} from "vitest";

import {
  MonitoringCancelledError,
  throwIfMonitoringCancelled,
} from "../../../lib/monitoring/cancellation";

describe("Monitoring cancellation", () => {

  it("allows execution without a signal", () => {
    expect(() =>
      throwIfMonitoringCancelled()
    ).not.toThrow();
  });

  it("allows execution with an active signal", () => {
    const controller = new AbortController();

    expect(() =>
      throwIfMonitoringCancelled(
        controller.signal
      )
    ).not.toThrow();
  });

  it("rejects execution with an aborted signal", () => {
    const controller = new AbortController();

    controller.abort();

    expect(() =>
      throwIfMonitoringCancelled(
        controller.signal
      )
    ).toThrow(MonitoringCancelledError);
  });

  it("uses a safe cancellation message", () => {
    const controller = new AbortController();

    controller.abort(
      new Error("Sensitive internal information")
    );

    expect(() =>
      throwIfMonitoringCancelled(
        controller.signal
      )
    ).toThrow(
      "Monitoring operation cancelled"
    );
  });

  it("provides a distinguishable error name", () => {
    const error =
      new MonitoringCancelledError();

    expect(error.name).toBe(
      "MonitoringCancelledError"
    );

    expect(error).toBeInstanceOf(Error);
  });
});