"use client";

import Link from "next/link";

export default function ApplicationError({
  retry,
}: {
  retry: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex min-h-screen items-center justify-center bg-tp-canvas px-6 text-tp-text"
    >
      <div className="w-full max-w-md rounded-2xl border border-tp-border bg-tp-surface p-8">
        <h1 className="text-xl font-semibold">
          Something went wrong
        </h1>

        <p className="mt-3 text-sm leading-6 text-tp-muted">
          TracePoint could not load this page.
          Please try again in a moment.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => retry()}
            className="rounded-lg bg-tp-accent px-4 py-2.5 text-sm font-semibold text-tp-canvas transition-colors hover:bg-tp-accent-hover"
          >
            Try again
          </button>

          <Link
            href="/"
            className="rounded-lg border border-tp-border px-4 py-2.5 text-sm font-medium hover:bg-tp-elevated/50"
          >
            Return home
          </Link>
        </div>
      </div>
    </div>
  );
}