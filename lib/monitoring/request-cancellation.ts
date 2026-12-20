import { REQUEST_TIMEOUT_MS } from "./constants";

import {
  MonitoringCancelledError,
  throwIfMonitoringCancelled,
} from "./cancellation";

export class RequestTimeoutError extends Error {
  constructor() {
    super("Monitoring request timed out");

    this.name = "RequestTimeoutError";
  }
}

export function createRequestCancellation(
  externalSignal?: AbortSignal
) {
  throwIfMonitoringCancelled(externalSignal);

  const timeoutController = new AbortController();

  const timeoutError = new RequestTimeoutError();

  const signal = externalSignal
    ? AbortSignal.any([
        timeoutController.signal,
        externalSignal,
      ])
    : timeoutController.signal;

  const timer = setTimeout(() => {
    timeoutController.abort(timeoutError);
  }, REQUEST_TIMEOUT_MS);

  function throwIfAborted() {
    if (!signal.aborted) {
      return;
    }

    if (signal.reason === timeoutError) {
      throw timeoutError;
    }

    throw new MonitoringCancelledError();
  }

  function dispose() {
    clearTimeout(timer);
  }

  return {
    signal,
    throwIfAborted,
    dispose,
  };
}