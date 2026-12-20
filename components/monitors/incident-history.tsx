import type {
  getIncidentHistory,
} from "@/lib/services/history.service";

type IncidentHistoryProps = {
  incidents: Awaited<
    ReturnType<typeof getIncidentHistory>
  >["items"];
};

function formatDate(value: string | null) {
  if (!value) return "—";

  return (
    new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(new Date(value)) + " UTC"
  );
}

export default function IncidentHistory({
  incidents,
}: IncidentHistoryProps) {
  if (incidents.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-tp-muted">
        No incidents recorded.
      </p>
    );
  }

  return (
    <div className="mt-4 space-y-3">
      {incidents.map((incident) => (
        <article
          key={incident.id}
          className="rounded-lg border border-tp-border bg-white/[0.02] p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              className={`text-sm font-medium ${
                incident.status === "OPEN"
                  ? "text-tp-unhealthy"
                  : incident.status === "RESOLVED"
                    ? "text-tp-healthy"
                    : "text-tp-accent"
              }`}
            >
              {incident.status.replaceAll("_", " ")}
            </p>

            <p className="text-xs text-tp-muted">
              {formatDate(incident.confirmedAt)}
            </p>
          </div>

          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-tp-subtle">
                First failure
              </dt>

              <dd className="mt-1 text-tp-muted">
                {formatDate(
                  incident.firstFailureAt
                )}
              </dd>
            </div>

            <div>
              <dt className="text-tp-subtle">
                Confirmed
              </dt>

              <dd className="mt-1 text-tp-muted">
                {formatDate(
                  incident.confirmedAt
                )}
              </dd>
            </div>

            <div>
              <dt className="text-tp-subtle">
                Resolved
              </dt>

              <dd className="mt-1 text-tp-muted">
                {formatDate(
                  incident.resolvedAt
                )}
              </dd>
            </div>

            <div>
              <dt className="text-tp-subtle">
                Closed without recovery
              </dt>

              <dd className="mt-1 text-tp-muted">
                {formatDate(
                  incident.closedAt
                )}
              </dd>
            </div>
          </dl>

          {incident.closureReason && (
            <p className="mt-4 text-xs text-tp-accent">
              {incident.closureReason.replaceAll(
                "_",
                " "
              )}
            </p>
          )}
        </article>
      ))}
    </div>
  );
}