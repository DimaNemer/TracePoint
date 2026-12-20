export type MonitorHealth =
  | "HEALTHY"
  | "UNHEALTHY";

export type MonitoringErrorCode =
  | "REQUEST_TIMEOUT"
  | "DNS_FAILURE"
  | "CONNECTION_REFUSED"
  | "CONNECTION_RESET"
  | "TLS_ERROR"
  | "UNKNOWN_NETWORK_ERROR";

type BaseCheckResult = {
  startedAt: Date;
  completedAt: Date;
  responseTimeMs: number;
};

export type HttpResponseResult = BaseCheckResult & {
  outcome: "HTTP_RESPONSE";
  health: MonitorHealth;
  httpStatus: number;
  errorCode: null;
};

export type TimeoutResult = BaseCheckResult & {
  outcome: "TIMEOUT";
  health: "UNHEALTHY";
  httpStatus: null;
  errorCode: "REQUEST_TIMEOUT";
};

export type NetworkErrorResult = BaseCheckResult & {
  outcome: "NETWORK_ERROR";
  health: "UNHEALTHY";
  httpStatus: null;
  errorCode: Exclude<
    MonitoringErrorCode,
    "REQUEST_TIMEOUT"
  >;
};

export type CheckExecutionResult =
  | HttpResponseResult
  | TimeoutResult
  | NetworkErrorResult;