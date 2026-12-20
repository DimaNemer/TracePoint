import {
  Activity,
  HeartPulse,
  AlertTriangle,
  Gauge,
  Timer,
  ShieldCheck,
} from "lucide-react";

import type {
  getDashboardAnalytics,
} from "@/lib/services/analytics.service";

type DashboardStatsProps = {
  analytics: Awaited<
    ReturnType<typeof getDashboardAnalytics>
  >;
};

export default function DashboardStats({
  analytics,
}: DashboardStatsProps) {
  const metrics = [
    {
      label: "Total Monitors",
      value: `${analytics.totalMonitors}/10`,
      description:
        `${analytics.activeMonitors} active · ${analytics.pausedMonitors} paused`,
      icon: Activity,
      color: "text-tp-accent",
    },
    {
      label: "Healthy Monitors",
      value: analytics.healthyMonitors,
      description:
        `${analytics.unhealthyMonitors} unhealthy · ${analytics.unknownMonitors} unknown`,
      icon: HeartPulse,
      color: "text-tp-healthy",
    },
    {
      label: "Open Incidents",
      value: analytics.openIncidents,
      description:
        analytics.openIncidents > 0
          ? "Requires attention"
          : "No open incidents",
      icon: AlertTriangle,
      color:
        analytics.openIncidents > 0
          ? "text-tp-unhealthy"
          : "text-tp-healthy",
    },
    {
      label: "Check-based Uptime",
      value:
        analytics.uptimePercentage != null
          ? `${analytics.uptimePercentage}%`
          : "N/A",
      description:
        `${analytics.totalChecks} completed checks`,
      icon: Gauge,
      color: "text-tp-accent",
    },
    {
      label: "Average Response Time",
      value:
        analytics.averageResponseTimeMs != null
          ? `${analytics.averageResponseTimeMs} ms`
          : "N/A",
      description: "Recorded HTTP responses",
      icon: Timer,
      color: "text-tp-accent",
    },
    {
      label: "Monitoring Coverage",
      value:
        analytics.coveragePercentage != null
          ? `${analytics.coveragePercentage}%`
          : "N/A",
      description:
        `${analytics.missedSlots} missed · ${analytics.interruptedSlots} interrupted`,
      icon: ShieldCheck,
      color: "text-tp-subtle",
    },
  ];

  return (
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {metrics.map(
        ({
          label,
          value,
          description,
          icon: Icon,
          color,
        }) => (
          <div
            key={label}
            className="flex h-full flex-col rounded-2xl border border-tp-border bg-tp-surface p-5"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-tp-muted">
                {label}
              </p>

              <Icon
                size={20}
                className={color}
              />
            </div>

            <p className="mt-4 text-2xl font-semibold text-tp-text">
              {value}
            </p>

            <p className="mt-auto pt-2 text-xs text-tp-subtle">
              {description}
            </p>
          </div>
        )
      )}
    </section>
  );
}