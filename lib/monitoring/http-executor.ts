import { request } from "node:https";
import { performance } from "node:perf_hooks";

import { REQUEST_TIMEOUT_MS } from "./constants";
import { resolveDestination } from "./resolve-destination";
import { createPinnedLookup } from "./pinned-lookup";
import { evaluateResponse } from "./evaluate-response";
import { classifyNetworkError } from "./classify-network-error";

import {
  createRequestCancellation,
  RequestTimeoutError,
} from "./request-cancellation";

import {
  MonitoringCancelledError,
  throwIfMonitoringCancelled,
} from "./cancellation";

import { waitWithAbort } from "./abortable";

import { createMonitorSchema } from "../validation/monitor";
import { UnsafeUrlError } from "../security/ssrf";

import type { CheckExecutionResult } from "./types";

import type { ClientRequest } from "node:http";

import {
  trackRequestDrainage,
} from "./request-drainage";

type HttpExecutionInput = {
  url: string;
  method: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE";
  expectedStatuses: readonly number[];
  headers?: Record<string, string>;
  body?: unknown;
};

export async function executeHttpCheck(
  input: HttpExecutionInput,
  externalSignal?: AbortSignal
): Promise<CheckExecutionResult> {

  // 1. Reject an already cancelled operation.

  throwIfMonitoringCancelled(externalSignal);

  // 2. Validate again at the execution boundary.

  const config = createMonitorSchema.parse({
    ...input,
    name: "Execution validation",
  });

  const startedAt = new Date();
  const startTime = performance.now();

  // 3. Combine internal timeout and external cancellation.

  const cancellation =
    createRequestCancellation(externalSignal);
    let activeRequest: ClientRequest | undefined;

let requestDrainage: Promise<void> | undefined;

  const getTiming = () => ({
    startedAt,
    completedAt: new Date(),
    responseTimeMs: Math.round(
      performance.now() - startTime
    ),
  });

  function assertExecutionAllowed() {
    cancellation.throwIfAborted();

    if (
      performance.now() - startTime >=
      REQUEST_TIMEOUT_MS
    ) {
      throw new RequestTimeoutError();
    }
  }

  try {
    // 4. Resolve and validate the destination.

    const destination = await waitWithAbort(
      resolveDestination(config.url),
      cancellation.signal
    );

    assertExecutionAllowed();

    // 5. Prepare request headers and body.

    const headers = {
      ...config.headers,
    };

    const body =
      config.body !== undefined
        ? JSON.stringify(config.body)
        : undefined;

    if (body !== undefined) {
      const hasContentType = Object.keys(headers).some(
        (name) => name.toLowerCase() === "content-type"
      );

      if (!hasContentType) {
        headers["Content-Type"] = "application/json";
      }

      headers["Content-Length"] = String(
        Buffer.byteLength(body, "utf8")
      );
    }

    // 6. Verify cancellation and deadline before dispatch.

    assertExecutionAllowed();

    // 7. Execute the HTTPS request.

    const executionPromise = new Promise<number>(
  (resolve, reject) => {
    const req = request(
      destination.url,
      {
        method: config.method,
        headers,
        lookup: createPinnedLookup(destination),
        family: destination.family,
        rejectUnauthorized: true,
        agent: false,
        signal: cancellation.signal,
        maxHeaderSize: 16 * 1024,
      },
      (response) => {
        const status = response.statusCode;

        response.on("error", () => {});

        response.destroy();

        if (status === undefined) {
          reject(
            new Error("Missing HTTP status")
          );

          return;
        }

        resolve(status);
      }
    );

    activeRequest = req;

    const drainage =
      trackRequestDrainage(req);

    requestDrainage = drainage.drained;

    req.once("error", reject);

    req.once("close", () => {
      reject(
        new Error(
          "Request closed before receiving an HTTP status"
        )
      );
    });

    try {
      req.end(body);
    } catch (error) {
      req.destroy();

      reject(error);
    }
  }
);

    const httpStatus = await waitWithAbort(
      executionPromise,
      cancellation.signal
    );

    // 8. Verify execution is still valid.

    assertExecutionAllowed();

    return {
      ...getTiming(),
      outcome: "HTTP_RESPONSE",
      health: evaluateResponse(
        httpStatus,
        config.expectedStatuses
      ),
      httpStatus,
      errorCode: null,
    };
  } catch (error) {
    // Security violations are not API downtime.

    if (error instanceof UnsafeUrlError) {
      throw error;
    }

    // Normalize the cancellation source.

    let executionError = error;

    try {
      cancellation.throwIfAborted();
    } catch (abortError) {
      executionError = abortError;
    }

    // Worker cancellation is not API downtime.

    if (
      executionError instanceof MonitoringCancelledError
    ) {
      throw executionError;
    }

    // Internal request timeout is an unhealthy result.

    if (
      executionError instanceof RequestTimeoutError
    ) {
      return {
        ...getTiming(),
        outcome: "TIMEOUT",
        health: "UNHEALTHY",
        httpStatus: null,
        errorCode: "REQUEST_TIMEOUT",
      };
    }

    // Invalid configuration is not API downtime.

    if (
      executionError instanceof TypeError ||
      executionError instanceof RangeError
    ) {
      throw executionError;
    }

    return {
      ...getTiming(),
      outcome: "NETWORK_ERROR",
      health: "UNHEALTHY",
      httpStatus: null,
      errorCode: classifyNetworkError(executionError),
    };
  } finally {
  cancellation.dispose();

  if (activeRequest) {
    activeRequest.destroy();
  }

  if (requestDrainage) {
    await requestDrainage;
  }
}
}