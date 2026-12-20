import { Suspense } from "react";
import Link from "next/link";

import {
  redirect,
  notFound,
} from "next/navigation";

import { ArrowLeft } from "lucide-react";

import { auth } from "@/auth";

import {
  getMonitorById,
} from "@/lib/services/monitor.service";

import {
  getMonitorAnalytics,
} from "@/lib/services/analytics.service";

import {
  getCheckHistory,
  getIncidentHistory,
} from "@/lib/services/history.service";

import {
  historyQuerySchema,
  incidentHistoryQuerySchema,
} from "@/lib/validation/history";

import MonitorDetails from
  "@/components/monitors/monitor-details";

import HistoryPagination from
  "@/components/shared/history-pagination";

import Loading from "./loading";

export const metadata = {
  title: "Monitor Details | TracePoint",

  description:
    "View API monitoring performance and configuration.",

  robots: {
    index: false,
    follow: false,
  },
};

type MonitorPageProps = {
  params: Promise<{
    id: string;
  }>;

  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
};

async function MonitorDetailsContent({
  params,
  searchParams,
}: MonitorPageProps) {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  const [{ id }, search] =
    await Promise.all([
      params,
      searchParams,
    ]);

  const period =
    search.period === "7d" ||
    search.period === "30d"
      ? search.period
      : "24h";

  const monitor = await getMonitorById(
    session.user.id,
    id
  );

  if (!monitor) {
    notFound();
  }

  const parsedChecks =
    historyQuerySchema.safeParse({
      limit: 20,
      cursor: search.checkCursor,
    });

  const checkQuery = parsedChecks.success
    ? parsedChecks.data
    : historyQuerySchema.parse({
        limit: 20,
      });

  const parsedIncidents =
    incidentHistoryQuerySchema.safeParse({
      limit: 10,
      cursor: search.incidentCursor,
    });

  const incidentQuery = parsedIncidents.success
    ? parsedIncidents.data
    : incidentHistoryQuerySchema.parse({
        limit: 10,
      });

  const [analytics, checks, incidents] =
    await Promise.all([
      getMonitorAnalytics(
        session.user.id,
        id,
        period
      ),

      getCheckHistory(
        session.user.id,
        id,
        checkQuery
      ),

      getIncidentHistory(
        session.user.id,
        id,
        incidentQuery
      ),
    ]);

  const paginationQuery: Record<string, string> = {
    period,
  };

  if (checkQuery.cursor) {
    paginationQuery.checkCursor =
      checkQuery.cursor;
  }

  if (incidentQuery.cursor) {
    paginationQuery.incidentCursor =
      incidentQuery.cursor;
  }

  return (
    <MonitorDetails
      monitor={monitor}
      analytics={analytics}
      checks={checks.items}
      incidents={incidents.items}
      period={period}

      checkNavigation={
        <HistoryPagination
          pathname={`/monitors/${id}`}
          query={paginationQuery}
          cursorKey="checkCursor"
          nextCursor={
            checks.pagination.nextCursor
          }
        />
      }

      incidentNavigation={
        <HistoryPagination
          pathname={`/monitors/${id}`}
          query={paginationQuery}
          cursorKey="incidentCursor"
          nextCursor={
            incidents.pagination.nextCursor
          }
        />
      }
    />
  );
}

export default function MonitorDetailsPage({
  params,
  searchParams,
}: MonitorPageProps) {
  return (
    <div className="space-y-5">
      <Link
        href="/monitors"
        className="inline-flex items-center gap-2 text-sm text-tp-muted transition-colors hover:text-tp-accent-hover"
      >
        <ArrowLeft size={17} />

        Back to monitors
      </Link>

      <Suspense fallback={<Loading />}>
        <MonitorDetailsContent
          params={params}
          searchParams={searchParams}
        />
      </Suspense>
    </div>
  );
}