"use client";

import { AlertCircle, RefreshCw } from "lucide-react";

type MonitorsErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export default function MonitorsError({
  reset,
}: MonitorsErrorProps) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center rounded-xl border border-tp-border bg-tp-surface px-6 py-16 text-center"
    >
      <div className="rounded-full bg-tp-unhealthy/10 p-4 text-tp-unhealthy">
        <AlertCircle size={32} />
      </div>

      <h2 className="mt-5 text-lg font-semibold text-tp-text">
        Unable to load monitors
      </h2>

      <p className="mt-2 max-w-sm text-sm text-tp-muted">
        Something went wrong while retrieving your
        monitors. Please try again.
      </p>

      <button
        type="button"
        onClick={reset}
        className="mt-6 flex items-center gap-2 rounded-lg border border-tp-border px-4 py-2.5 text-sm text-tp-text transition-colors hover:bg-tp-elevated/50"
      >
        <RefreshCw size={16} />
        Try again
      </button>
    </div>
  );
}