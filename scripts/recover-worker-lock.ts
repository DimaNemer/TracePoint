import { loadEnvConfig } from "@next/env";

async function main(): Promise<void> {
  try {
    loadEnvConfig(process.cwd());

    const { runWorkerRecoveryCommand } =
      await import(
        "../lib/monitoring/worker-recovery-command"
      );

    process.exitCode =
      await runWorkerRecoveryCommand(
        process.argv.slice(2)
      );
  } catch (error) {
    console.error("[worker-recovery] Startup failed", {
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    process.exitCode = 1;
  }
}

void main();