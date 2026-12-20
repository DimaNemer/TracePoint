import { describe, expect, it } from "vitest";

import {
  classifyNetworkError,
} from "../../lib/monitoring/classify-network-error";

function createError(code: string) {
  return Object.assign(new Error("Test error"), {
    code,
  });
}

describe("classifyNetworkError", () => {
  it("classifies DNS failures", () => {
    expect(
      classifyNetworkError(createError("ENOTFOUND"))
    ).toBe("DNS_FAILURE");
  });

  it("classifies temporary DNS failures", () => {
    expect(
      classifyNetworkError(createError("EAI_AGAIN"))
    ).toBe("DNS_FAILURE");
  });

  it("classifies refused connections", () => {
    expect(
      classifyNetworkError(createError("ECONNREFUSED"))
    ).toBe("CONNECTION_REFUSED");
  });

  it("classifies reset connections", () => {
    expect(
      classifyNetworkError(createError("ECONNRESET"))
    ).toBe("CONNECTION_RESET");
  });

  it("classifies expired certificates", () => {
    expect(
      classifyNetworkError(createError("CERT_HAS_EXPIRED"))
    ).toBe("TLS_ERROR");
  });

  it("classifies TLS hostname errors", () => {
    expect(
      classifyNetworkError(
        createError("ERR_TLS_CERT_ALTNAME_INVALID")
      )
    ).toBe("TLS_ERROR");
  });

  it("handles unknown error codes", () => {
    expect(
      classifyNetworkError(createError("UNKNOWN"))
    ).toBe("UNKNOWN_NETWORK_ERROR");
  });

  it("handles errors without a code", () => {
    expect(
      classifyNetworkError(new Error("Unknown error"))
    ).toBe("UNKNOWN_NETWORK_ERROR");
  });
});