import { loadEnvConfig } from "@next/env";

async function main(): Promise<void> {
  try {
    loadEnvConfig(process.cwd());

    const { runWorkerLifecycle } = await import(
      "../lib/monitoring/worker-lifecycle"
    );

    process.exitCode = await runWorkerLifecycle();
  } catch (error) {
    console.error("[monitoring-worker] Startup failed", {
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    process.exitCode = 1;
  }
}

void main();