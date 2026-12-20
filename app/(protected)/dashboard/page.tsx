import { Suspense } from "react";
import { redirect } from "next/navigation";
import Link from "next/link";

import {
  getServerSession,
} from "@/lib/security/server-session";

import {
  getDashboardAnalytics,
  type AnalyticsPeriod,
} from "@/lib/services/analytics.service";

import {
  getRecentWorkspaceChecks,
} from "@/lib/services/workspace-history.service";

import DashboardStats from
  "@/components/dashboard/dashboard-stats";

import DashboardSkeleton from
  "@/components/dashboard/dashboard-skeleton";

import ResponseTimeChart from
  "@/components/monitors/response-time-chart";

import RecentMonitoringActivity from
  "@/components/dashboard/recent-monitoring-activity";

export const metadata = {
  title: "Dashboard",

  description:
    "View monitoring analytics and recent API activity.",
};

type DashboardPageProps = {
  searchParams: Promise<{
    period?: string;
  }>;
};

function RecentActivitySkeleton() {
  return (
    <section
      role="status"
      aria-label="Loading recent monitoring activity"
      className="animate-pulse rounded-2xl border border-tp-border bg-tp-surface p-5"
    >
      <div className="h-5 w-48 rounded bg-tp-elevated" />

      <div className="mt-4 space-y-3">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className="h-10 rounded-lg bg-tp-elevated/50"
          />
        ))}
      </div>
    </section>
  );
}

async function DashboardContent({
  searchParams,
}: DashboardPageProps) {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  const params = await searchParams;

  const period: AnalyticsPeriod =
    params.period === "7d" ||
    params.period === "30d"
      ? params.period
      : "24h";

  const analytics = await getDashboardAnalytics(
    session.user.id,
    period
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">
          Welcome back,{" "}
          {session.user.name ?? "Developer"}!
        </h1>

        <p className="mt-2 text-tp-muted">
          Here&apos;s an overview of your API monitoring
          workspace.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold text-tp-text">
          Monitoring overview
        </h2>

        <div
          aria-label="Analytics period"
          className="flex gap-1 rounded-lg border border-tp-border bg-tp-surface p-1"
        >
          {(["24h", "7d", "30d"] as const).map(
            (item) => (
              <Link
                key={item}
                href={`/dashboard?period=${item}`}
                scroll={false}
                aria-current={
                  period === item
                    ? "page"
                    : undefined
                }
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  period === item
                    ? "bg-tp-accent/10 text-tp-accent"
                    : "text-tp-muted hover:text-tp-text"
                }`}
              >
                {item}
              </Link>
            )
          )}
        </div>
      </div>

      <DashboardStats analytics={analytics} />

      <section className="rounded-2xl border border-tp-border bg-tp-surface p-4 sm:p-5">
        <h2 className="font-semibold text-tp-text">
          Response time
        </h2>

        <p className="mt-1 text-sm text-tp-muted">
          Average HTTP response measurements across
          your monitors.
        </p>

        <ResponseTimeChart
          data={analytics.responseTrend}
        />
      </section>
    </div>
  );
}

async function DashboardRecentActivity() {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  const checks = await getRecentWorkspaceChecks(
    session.user.id
  );

  return (
    <RecentMonitoringActivity checks={checks} />
  );
}

export default function DashboardPage(
  props: DashboardPageProps
) {
  return (
    <div className="space-y-6">
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardContent {...props} />
      </Suspense>

      <Suspense fallback={<RecentActivitySkeleton />}>
        <DashboardRecentActivity />
      </Suspense>
    </div>
  );
}