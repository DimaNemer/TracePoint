import {
  executeHttpCheck,
} from "../lib/monitoring/http-executor";

import {
  UnsafeUrlError,
} from "../lib/security/ssrf";

type TestScenario = {
  name: string;
  url: string;
  expectedStatuses: number[];
  expectedOutcome:
    | "HTTP_RESPONSE"
    | "TIMEOUT"
    | "NETWORK_ERROR"
    | "BLOCKED";
  expectedHealth?: "HEALTHY" | "UNHEALTHY";
  expectedHttpStatus?: number;
};

const scenarios: TestScenario[] = [
  {
    name: "Successful HTTP response",
    url: "https://httpbin.org/status/200",
    expectedStatuses: [200],
    expectedOutcome: "HTTP_RESPONSE",
    expectedHealth: "HEALTHY",
    expectedHttpStatus: 200,
  },
  {
    name: "Server error",
    url: "https://httpbin.org/status/500",
    expectedStatuses: [200],
    expectedOutcome: "HTTP_RESPONSE",
    expectedHealth: "UNHEALTHY",
    expectedHttpStatus: 500,
  },
  {
    name: "Custom expected status",
    url: "https://httpbin.org/status/401",
    expectedStatuses: [401],
    expectedOutcome: "HTTP_RESPONSE",
    expectedHealth: "HEALTHY",
    expectedHttpStatus: 401,
  },
  {
    name: "HTTP redirect",
    url: "https://httpbin.org/redirect/1",
    expectedStatuses: [200],
    expectedOutcome: "HTTP_RESPONSE",
    expectedHealth: "UNHEALTHY",
    expectedHttpStatus: 302,
  },

  {
    name: "DNS failure",
    url: "https://tracepoint-test.invalid",
    expectedStatuses: [200],
    expectedOutcome: "NETWORK_ERROR",
    expectedHealth: "UNHEALTHY",
  },
  {
    name: "Blocked private destination",
    url: "https://127.0.0.1",
    expectedStatuses: [200],
    expectedOutcome: "BLOCKED",
  },
  {
    name: "Blocked URL fragment",
    url: "https://example.com/#section",
    expectedStatuses: [200],
    expectedOutcome: "BLOCKED",
  },
];

async function main() {
  let passed = 0;
  let failed = 0;

  console.log("\nTracePoint HTTP Integration Tests\n");

  for (const scenario of scenarios) {
    console.log(`\nTesting: ${scenario.name}`);

    try {
      const result = await executeHttpCheck({
        url: scenario.url,
        method: "GET",
        expectedStatuses: scenario.expectedStatuses,
      });

      const matches =
        result.outcome === scenario.expectedOutcome &&
        (
          scenario.expectedHealth === undefined ||
          result.health === scenario.expectedHealth
        ) &&
        (
          scenario.expectedHttpStatus === undefined ||
          result.httpStatus === scenario.expectedHttpStatus
        );

      console.table({
        outcome: result.outcome,
        health: result.health,
        httpStatus: result.httpStatus,
        responseTimeMs: result.responseTimeMs,
        errorCode: result.errorCode,
      });

      if (matches) {
        passed++;
        console.log("PASS");
      } else {
        failed++;
        console.log("FAIL: Unexpected result");
      }
    } catch (error) {
      if (
        error instanceof UnsafeUrlError &&
        scenario.expectedOutcome === "BLOCKED"
      ) {
        passed++;
        console.log("PASS: Destination blocked");
      } else {
        failed++;
        console.log("FAIL: Unexpected execution error");
      }
    }
  }

  console.log("\n----------------------------");
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`Total: ${scenarios.length}`);
  console.log("----------------------------\n");

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch(() => {
  console.error("Integration test execution failed");
  process.exitCode = 1;
});