import Link from "next/link";

import {
  ArrowUpRight,
  Activity,
} from "lucide-react";

import type {
  getRecentWorkspaceChecks,
} from "@/lib/services/workspace-history.service";

type RecentCheck = Awaited<
  ReturnType<typeof getRecentWorkspaceChecks>
>[number];

type Props = {
  checks: RecentCheck[];
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value)) + " UTC";
}

export default function RecentMonitoringActivity({
  checks,
}: Props) {
  return (
    <section className="rounded-xl border border-tp-border bg-tp-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div>
          <h2 className="font-semibold text-tp-text">
            Recent monitoring activity
          </h2>

          <p className="mt-1 text-sm text-tp-muted">
            Latest completed checks across your monitors.
          </p>
        </div>

        <Link
          href="/monitors"
          className="inline-flex items-center gap-2 text-sm text-tp-accent hover:text-tp-accent"
        >
          View monitors

          <ArrowUpRight size={15} />
        </Link>
      </div>

      {checks.length === 0 ? (
        <div className="flex min-h-40 flex-col items-center justify-center gap-3 border-t border-tp-border p-5">
          <Activity
            size={32}
            className="text-tp-subtle"
          />

          <p className="text-sm text-tp-muted">
            No completed checks yet.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-tp-border border-t border-tp-border">
          {checks.map((check) => (
            <div
              key={check.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden="true"
                  className={
                    `h-2.5 w-2.5 shrink-0 rounded-full ` +
                    (check.health === "HEALTHY"
                      ? "bg-tp-healthy"
                      : "bg-tp-unhealthy")
                  }
                />

                <div className="min-w-0">
                  <Link
                    href={`/monitors/${check.monitorId}`}
                    className="break-words text-sm font-medium text-tp-text hover:text-tp-accent-hover"
                  >
                    {check.monitorName}
                  </Link>

                  <p className="mt-1 text-xs text-tp-muted">
                    {formatDate(check.completedAt)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={
                    check.health === "HEALTHY"
                      ? "text-xs text-tp-healthy"
                      : "text-xs text-tp-unhealthy"
                  }
                >
                  {check.health === "HEALTHY"
                    ? "Healthy"
                    : "Unhealthy"}
                </span>

                <span className="text-xs text-tp-muted">
                  {check.httpStatus !== null
                    ? `HTTP ${check.httpStatus}`
                    : check.outcome === "TIMEOUT"
                      ? "Timeout"
                      : "Network error"}
                </span>

                <span className="text-sm tabular-nums text-tp-muted">
                  {check.responseTimeMs} ms
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}