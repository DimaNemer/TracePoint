import { Activity } from "lucide-react";
import type { getMonitors } from "@/lib/services/monitor.service";
import MonitorActions from "./monitor-actions";
import Link from "next/link";
type Monitor = Awaited<
  ReturnType<typeof getMonitors>
>[number];

type MonitorCardProps = {
  monitor: Monitor;
};

export default function MonitorCard({
  monitor,
}: MonitorCardProps) {
  const isActive = monitor.status === "ACTIVE";

  const healthLabel =
    monitor.status === "PAUSED"
      ? "Monitoring paused"
      : monitor.status === "DELETING"
        ? "Deleting"
        : monitor.lastHealth === "HEALTHY"
          ? "Healthy"
          : monitor.lastHealth === "UNHEALTHY"
            ? "Unhealthy"
            : "Awaiting first check";

  const healthColor =
    monitor.status !== "ACTIVE"
      ? "text-tp-muted"
      : monitor.lastHealth === "HEALTHY"
        ? "text-tp-healthy"
        : monitor.lastHealth === "UNHEALTHY"
          ? "text-tp-unhealthy"
          : "text-tp-muted";

  const destination = new URL(monitor.url);

  const lastChecked = monitor.lastCheckedAt
    ? new Intl.DateTimeFormat("en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "UTC",
      }).format(new Date(monitor.lastCheckedAt)) + " UTC"
    : "—";

  return (
    <article className="flex h-full min-w-0 flex-col rounded-xl border border-tp-border bg-tp-surface p-4 transition-colors hover:border-tp-accent/20">
      <div className="flex items-center gap-3">
        <div className="shrink-0 rounded-lg bg-tp-accent/10 p-2.5 text-tp-accent">
          <Activity size={22} />
        </div>

        <div className="min-w-0 flex-1">
         <h2 className="truncate font-semibold text-tp-text">
  <Link
    href={`/monitors/${monitor.id}`}
    className="transition-colors hover:text-tp-accent-hover"
  >
    {monitor.name}
  </Link>
</h2>

          <p className="mt-1 truncate text-sm text-tp-muted">
            {destination.hostname}
          </p>
        </div>

       <div className="flex shrink-0 items-center gap-1">
  <span className="rounded-md bg-tp-elevated/50 px-2.5 py-1 text-xs font-medium text-tp-muted">
    {monitor.method}
  </span>

 <MonitorActions
  monitorId={monitor.id}
  monitorName={monitor.name}
  monitorStatus={monitor.status}
/>
</div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-tp-border pt-3">
        <span
          className={`flex items-center gap-2 text-xs font-medium ${
            isActive
              ? "text-tp-healthy"
              : "text-tp-muted"
          }`}
        >
          <span className="h-2 w-2 rounded-full bg-current" />

          {monitor.status === "ACTIVE"
            ? "Active"
            : monitor.status === "PAUSED"
              ? "Paused"
              : "Deleting"}
        </span>

        {monitor.status === "ACTIVE" && (
          <span className={`text-xs ${healthColor}`}>
            {healthLabel}
          </span>
        )}
      </div>

      <div className="mt-auto grid grid-cols-2 gap-3 pt-4 xl:grid-cols-3">
        <div>
          <p className="text-xs text-tp-muted">
            HTTP status
          </p>

          <p className="mt-1 font-semibold text-tp-text">
            {monitor.lastHttpStatus ?? "—"}
          </p>
        </div>

        <div>
          <p className="text-xs text-tp-muted">
            Response time
          </p>

          <p className="mt-1 font-semibold text-tp-text">
            {monitor.lastResponseTimeMs != null
              ? `${monitor.lastResponseTimeMs} ms`
              : "—"}
          </p>
        </div>

        <div className="col-span-2 xl:col-span-1">
          <p className="text-xs text-tp-muted">
            Last checked
          </p>

          <p className="mt-1 text-sm font-medium text-tp-text">
            {lastChecked}
          </p>
        </div>
      </div>
    </article>
  );
}