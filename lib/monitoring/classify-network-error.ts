import type { MonitoringErrorCode } from "./types";

type NetworkErrorCode = Exclude<
  MonitoringErrorCode,
  "REQUEST_TIMEOUT"
>;

export function classifyNetworkError(
  error: unknown
): NetworkErrorCode {
  const code =
    error instanceof Error && "code" in error
      ? String(error.code)
      : "";

  switch (code) {
    case "ENOTFOUND":
    case "EAI_AGAIN":
    case "ENODATA":
      return "DNS_FAILURE";

    case "ECONNREFUSED":
      return "CONNECTION_REFUSED";

    case "ECONNRESET":
      return "CONNECTION_RESET";
  }

  if (
    code.startsWith("ERR_TLS_") ||
    code.startsWith("ERR_SSL_") ||
    [
      "CERT_HAS_EXPIRED",
      "CERT_NOT_YET_VALID",
      "DEPTH_ZERO_SELF_SIGNED_CERT",
      "SELF_SIGNED_CERT_IN_CHAIN",
      "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
      "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
    ].includes(code)
  ) {
    return "TLS_ERROR";
  }

  return "UNKNOWN_NETWORK_ERROR";
}