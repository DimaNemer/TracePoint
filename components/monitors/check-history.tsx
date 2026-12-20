import type {
  getCheckHistory,
} from "@/lib/services/history.service";

type CheckHistoryProps = {
  checks: Awaited<
    ReturnType<typeof getCheckHistory>
  >["items"];
};

export default function CheckHistory({
  checks,
}: CheckHistoryProps) {
  if (checks.length === 0) {
    return (
      <p className="py-12 text-center text-sm text-tp-muted">
        No completed checks yet.
      </p>
    );
  }

  return (
    <div className="mt-5 overflow-x-auto">
      <table className="w-full whitespace-nowrap text-left text-sm">
        <thead className="border-b border-tp-border text-xs text-tp-muted">
          <tr>
            {[
              "Checked at (UTC)",
              "Health",
              "Outcome",
              "HTTP status",
              "Duration",
            ].map((label) => (
              <th
                key={label}
                scope="col"
                className="px-3 py-2.5 font-medium"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>

        <tbody className="divide-y divide-tp-border/70">
          {checks.map((check) => (
            <tr
              key={check.id}
              className="text-tp-muted"
            >
              <td className="px-3 py-3">
                {new Intl.DateTimeFormat("en-GB", {
                  dateStyle: "medium",
                  timeStyle: "medium",
                  timeZone: "UTC",
                }).format(
                  new Date(check.completedAt)
                )}
              </td>

              <td className="px-3 py-3">
                <span
                  className={
                    check.health === "HEALTHY"
                      ? "text-tp-healthy"
                      : "text-tp-unhealthy"
                  }
                >
                  {check.health === "HEALTHY"
                    ? "Healthy"
                    : "Unhealthy"}
                </span>
              </td>

              <td className="px-3 py-3">
                {check.outcome.replaceAll("_", " ")}
              </td>

              <td className="px-3 py-3">
                {check.httpStatus ?? "—"}
              </td>

              <td className="px-3 py-3">
                {check.responseTimeMs != null
                  ? `${check.responseTimeMs} ms`
                  : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}