import type {
  Notification,
} from "../../models/notification";

type NotificationEmailInput = Pick<
  Notification,
  "kind" | "monitorName" | "occurredAt"
>;

export function buildNotificationEmail(
  input: NotificationEmailInput
) {
  if (
    !Number.isFinite(
      input.occurredAt.getTime()
    )
  ) {
    throw new RangeError(
      "Invalid notification date"
    );
  }

  const monitorName = input.monitorName
    .replace(/[\r\n]+/g, " ")
    .trim();

  if (!monitorName) {
    throw new Error(
      "Monitor name is required"
    );
  }

  const occurredAt =
    new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "medium",
      timeZone: "UTC",
    }).format(input.occurredAt) + " UTC";

  if (input.kind === "INCIDENT_OPENED") {
    return {
      subject:
        `[TracePoint] Incident detected: ${monitorName}`,

      text: [
        "TracePoint monitoring alert",
        "",
        `Monitor: ${monitorName}`,
        "Incident: Open",
        `Incident time: ${occurredAt}`,
        "",
        "TracePoint detected consecutive unhealthy checks.",
        "",
        "Monitoring will continue automatically.",
        "Sign in to TracePoint to investigate this incident.",
      ].join("\n"),
    };
  }

  if (input.kind === "INCIDENT_RESOLVED") {
    return {
      subject:
        `[TracePoint] Incident resolved: ${monitorName}`,

      text: [
        "TracePoint recovery notification",
        "",
        `Monitor: ${monitorName}`,
        "Incident: Resolved",
        `Recovery time: ${occurredAt}`,
        "",
        "TracePoint received a healthy monitoring result.",
        "",
        "Sign in to TracePoint to review the incident history.",
      ].join("\n"),
    };
  }

  throw new Error(
    "Unsupported notification kind"
  );
}