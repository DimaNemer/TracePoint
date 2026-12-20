import {
  Activity,
  Timer,
  Globe,
  Clock,
} from "lucide-react";
import ResponseTimeChart from "./response-time-chart";
import CheckHistory from "./check-history";
import IncidentHistory from "./incident-history";

import type {
  getMonitorAnalytics,
} from "@/lib/services/analytics.service";

import type {
  getCheckHistory,
  getIncidentHistory,
} from "@/lib/services/history.service";
import type { getMonitorById } from "@/lib/services/monitor.service";

import MonitorActions from "./monitor-actions";

import type { ReactNode } from "react";

type Monitor = NonNullable<
  Awaited<ReturnType<typeof getMonitorById>>
>;

type MonitorDetailsProps = {
  monitor: Monitor;

  analytics: Awaited<
    ReturnType<typeof getMonitorAnalytics>
  >;

  checks: Awaited<
    ReturnType<typeof getCheckHistory>
  >["items"];

  incidents: Awaited<
    ReturnType<typeof getIncidentHistory>
  >["items"];
  checkNavigation?: ReactNode;
incidentNavigation?: ReactNode;
period: "24h" | "7d" | "30d";
};

function formatDate(date: Date | null | undefined) {
  if (!date) return "Not checked yet";

  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(date)) + " UTC";
}

function formatExpectedStatuses(statuses: number[]) {
  const sorted = [...new Set(statuses)].sort(
    (a, b) => a - b
  );

  const isDefault =
    sorted.length === 100 &&
    sorted.every((status, index) => status === 200 + index);

  return isDefault
    ? "200–299 (2xx)"
    : sorted.join(", ");
}

export default function MonitorDetails({
  monitor,
  analytics,
  checks,
  incidents,
  period,
  checkNavigation,
  incidentNavigation,
}: MonitorDetailsProps) {
  const isPaused = monitor.status === "PAUSED";

  const statusLabel =
    monitor.status === "ACTIVE"
      ? "Active"
      : isPaused
        ? "Paused"
        : "Deleting";

  const healthLabel =
    monitor.status !== "ACTIVE"
      ? statusLabel
      : monitor.lastHealth === "HEALTHY"
        ? "Healthy"
        : monitor.lastHealth === "UNHEALTHY"
          ? "Unhealthy"
          : "Awaiting first check";

  const metrics = [
   {
 label: `Uptime (${period})`,
  value:
    analytics.uptimePercentage != null
      ? `${analytics.uptimePercentage}%`
      : "N/A",
  icon: Activity,
},
    {
      label: "Last response time",
      value:
        monitor.lastResponseTimeMs != null
          ? `${monitor.lastResponseTimeMs} ms`
          : "—",
      icon: Timer,
    },
    {
      label: "Last HTTP status",
      value: monitor.lastHttpStatus ?? "—",
      icon: Globe,
    },
    {
      label: "Last checked",
      value: formatDate(monitor.lastCheckedAt),
      icon: Clock,
    },
  ];

  const configuration = [
    {
      label: "Endpoint URL",
      value: monitor.url,
    },
    {
      label: "HTTP method",
      value: monitor.method,
    },
    {
      label: "Check interval",
      value: "Every 5 minutes",
    },
    {
      label: "Request timeout",
    value: "10 seconds",
    },
    {
      label: "Expected HTTP statuses",
      value: formatExpectedStatuses(
        monitor.expectedStatuses
      ),
    },
    {
      label: "Next scheduled check",
      value:
        monitor.status !== "ACTIVE"
          ? "Not scheduled"
          : monitor.nextCheckAt
            ? formatDate(monitor.nextCheckAt)
            : "Not scheduled",
    },
    {
      label: "Created at",
      value: formatDate(monitor.createdAt),
    },
    {
  label: "Email notifications",
  value: monitor.emailNotificationsEnabled
    ? "Enabled"
    : "Disabled",
},
  ];

  return (
    <div className="space-y-5">
      {/* Monitor header */}
      <section className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-4">
          <div className="shrink-0 rounded-xl bg-tp-accent/10 p-4 text-tp-accent">
            <Activity size={28} />
          </div>

          <div className="min-w-0">
            <h1 className="break-words text-2xl font-semibold text-tp-text sm:text-3xl">
              {monitor.name}
            </h1>

            <p className="mt-1 break-all text-sm text-tp-muted">
              {monitor.hostname}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              <span className="rounded-md bg-tp-elevated/50 px-2.5 py-1 text-xs font-medium text-tp-muted">
                {monitor.method}
              </span>

              <span
                className={`flex items-center gap-2 text-xs font-medium ${
                  monitor.status === "ACTIVE"
                    ? "text-tp-healthy"
                    : "text-tp-muted"
                }`}
              >
                <span className="h-2 w-2 rounded-full bg-current" />

                {statusLabel}
              </span>

              {monitor.status === "ACTIVE" && (
                <span className="text-xs text-tp-muted">
                  {healthLabel}
                </span>
              )}
            </div>
          </div>
        </div>

        <MonitorActions
          monitorId={monitor.id}
          monitorName={monitor.name}
          monitorStatus={monitor.status}
          redirectAfterDelete="/monitors"
        />
      </section>

      {/* Monitoring metrics */}
      <section
        aria-label="Monitoring metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {metrics.map(({ label, value, icon: Icon }) => (
          <div
            key={label}
            className="min-w-0 rounded-xl border border-tp-border bg-tp-surface p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm text-tp-muted">
                {label}
              </p>

              <Icon
                size={18}
                className="shrink-0 text-tp-accent"
              />
            </div>

            <p className="mt-3 break-words text-xl font-semibold text-tp-text">
              {value}
            </p>
          </div>
        ))}
      </section>

      {/* Monitor configuration */}
      <section className="rounded-xl border border-tp-border bg-tp-surface p-4 sm:p-5">
        <h2 className="font-semibold text-tp-text">
          Monitor configuration
        </h2>

        <p className="mt-1 text-sm text-tp-muted">
          Current endpoint and monitoring settings.
        </p>

        <dl className="mt-4 divide-y divide-tp-border">
          {configuration.map(({ label, value }) => (
            <div
              key={label}
              className="grid grid-cols-1 gap-1.5 py-3 sm:grid-cols-2 sm:gap-4"
            >
              <dt className="text-sm text-tp-muted">
                {label}
              </dt>

              <dd className="break-all text-sm text-tp-muted sm:text-right">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Response time history */}
      <section className="rounded-xl border border-tp-border bg-tp-surface p-4 sm:p-5">
        <h2 className="font-semibold text-tp-text">
          Response time history
        </h2>

        <p className="mt-1 text-sm text-tp-muted">
          Track API performance over time.
        </p>

<ResponseTimeChart
  data={analytics.responseTrend}
/>
      </section>

      {/* Recent checks */}
      <section className="rounded-xl border border-tp-border bg-tp-surface p-4 sm:p-5">
        <h2 className="font-semibold text-tp-text">
          Recent checks
        </h2>

        <p className="mt-1 text-sm text-tp-muted">
          View individual monitoring results.
        </p>

        <CheckHistory checks={checks} />
{checkNavigation}
      </section>
      
      <section className="rounded-xl border border-tp-border bg-tp-surface p-4 sm:p-5">
  <h2 className="font-semibold text-tp-text">
    Incident history
  </h2>

  <p className="mt-1 text-sm text-tp-muted">
    Track detected failures and recovery events.
  </p>

  <IncidentHistory incidents={incidents} />
  {incidentNavigation}
</section>

    </div>
  );
}