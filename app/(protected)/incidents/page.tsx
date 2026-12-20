import { Suspense } from "react";
import Link from "next/link";

import { redirect } from "next/navigation";

import {
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  ArrowUpRight,
} from "lucide-react";

import {
  getServerSession,
} from "@/lib/security/server-session";

import {
  getWorkspaceIncidents,
} from "@/lib/services/workspace-history.service";

import {
  workspaceIncidentQuerySchema,
} from "@/lib/validation/history";

import HistoryPagination from
  "@/components/shared/history-pagination";

export const metadata = {
  title: "Incidents",

  description:
    "View and investigate API monitoring incidents.",

  robots: {
    index: false,
    follow: false,
  },
};

type PageProps = {
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
};

const filters = [
  {
    label: "All incidents",
    value: "",
  },
  {
    label: "Open",
    value: "OPEN",
  },
  {
    label: "Resolved",
    value: "RESOLVED",
  },
  {
    label: "Closed",
    value: "CLOSED_UNVERIFIED",
  },
] as const;

function formatDate(value: string | null) {
  if (!value) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value)) + " UTC";
}

function getStatusPresentation(status: string) {
  switch (status) {
    case "OPEN":
      return {
        label: "Open",
        icon: AlertTriangle,
        className: "text-tp-unhealthy bg-tp-unhealthy/10",
      };

    case "RESOLVED":
      return {
        label: "Resolved",
        icon: CheckCircle2,
        className:
          "text-tp-healthy bg-tp-healthy/10",
      };

    default:
      return {
        label: "Closed — unverified",
        icon: CircleHelp,
        className: "text-tp-accent bg-tp-accent/10",
      };
  }
}

function IncidentsSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading incidents"
      className="space-y-3 motion-safe:animate-pulse"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <div
          key={index}
          className="h-36 rounded-xl border border-tp-border bg-tp-surface"
        />
      ))}
    </div>
  );
}

async function IncidentsContent({
  searchParams,
}: PageProps) {
const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  const params = await searchParams;

  const parsed =
    workspaceIncidentQuerySchema.safeParse({
      status: params.status,
      cursor: params.cursor,
      limit: 20,
    });

  const query = parsed.success
    ? parsed.data
    : workspaceIncidentQuerySchema.parse({
        limit: 20,
      });

  const incidents = await getWorkspaceIncidents(
    session.user.id,
    query
  );

  const paginationQuery: Record<string, string> = {};

  if (query.status) {
    paginationQuery.status = query.status;
  }

  if (query.cursor) {
    paginationQuery.cursor = query.cursor;
  }

  return (
    <div className="space-y-5">
      <nav
        aria-label="Filter incidents"
        className="flex flex-wrap gap-2"
      >
        {filters.map((filter) => {
          const selected =
            (query.status ?? "") === filter.value;

          return (
            <Link
              key={filter.label}
              href={
                filter.value
                  ? `/incidents?status=${filter.value}`
                  : "/incidents"
              }
              aria-current={
                selected ? "page" : undefined
              }
              className={
                `rounded-lg border px-4 py-2 text-sm ` +
                (selected
                  ? "border-tp-accent/30 bg-tp-accent/10 text-tp-accent"
                  : "border-tp-border bg-tp-surface text-tp-muted hover:text-tp-text")
              }
            >
              {filter.label}
            </Link>
          );
        })}
      </nav>

      {incidents.items.length === 0 ? (
        <section className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-tp-border bg-tp-surface p-8 text-center">
          <AlertTriangle
            size={36}
            className="text-tp-subtle"
          />

          <h2 className="mt-4 font-medium text-tp-text">
            No incidents found
          </h2>

          <p className="mt-2 text-sm text-tp-muted">
            No incidents match the selected filter.
          </p>
        </section>
      ) : (
        <section
          aria-label="Incident history"
          className="space-y-3"
        >
          {incidents.items.map((incident) => {
            const presentation =
              getStatusPresentation(
                incident.status
              );

            const Icon = presentation.icon;

            return (
              <article
                key={incident.id}
                className="rounded-xl border border-tp-border bg-tp-surface p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/monitors/${incident.monitorId}`}
                      className="inline-flex max-w-full items-center gap-2 break-words font-semibold text-tp-text hover:text-tp-accent-hover"
                    >
                      {incident.monitorName}

                      <ArrowUpRight size={15} />
                    </Link>

                    <p className="mt-2 text-sm text-tp-muted">
                      Confirmed{" "}
                      {formatDate(incident.confirmedAt)}
                    </p>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium ${presentation.className}`}
                  >
                    <Icon size={15} />

                    {presentation.label}
                  </span>
                </div>

                <dl className="mt-4 grid gap-3 border-t border-tp-border pt-4 sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-tp-muted">
                      First failure
                    </dt>

                    <dd className="mt-1 text-sm text-tp-muted">
                      {formatDate(
                        incident.firstFailureAt
                      )}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-xs text-tp-muted">
                      Resolved at
                    </dt>

                    <dd className="mt-1 text-sm text-tp-muted">
                      {formatDate(
                        incident.resolvedAt
                      )}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-xs text-tp-muted">
                      Closed at
                    </dt>

                    <dd className="mt-1 text-sm text-tp-muted">
                      {formatDate(
                        incident.closedAt
                      )}
                    </dd>
                  </div>
                </dl>

                {incident.closureReason && (
                  <p className="mt-4 text-xs text-tp-accent">
                    {incident.closureReason ===
                    "MONITOR_PAUSED"
                      ? "Monitor paused before recovery was verified."
                      : "Configuration changed before recovery was verified."}
                  </p>
                )}
              </article>
            );
          })}
        </section>
      )}

      <HistoryPagination
        pathname="/incidents"
        query={paginationQuery}
        cursorKey="cursor"
        nextCursor={
          incidents.pagination.nextCursor
        }
      />
    </div>
  );
}

export default function IncidentsPage({
  searchParams,
}: PageProps) {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-tp-text sm:text-3xl">
          Incidents
        </h1>

        <p className="mt-2 text-sm text-tp-muted">
          Investigate endpoint failures and track
          their recovery.
        </p>
      </div>

      <Suspense fallback={<IncidentsSkeleton />}>
        <IncidentsContent
          searchParams={searchParams}
        />
      </Suspense>
    </div>
  );
}