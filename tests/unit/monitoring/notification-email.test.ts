import {
  describe,
  expect,
  it,
} from "vitest";

import {
  buildNotificationEmail,
} from "../../../lib/monitoring/notification-email";

const occurredAt = new Date(
  "2026-12-18T12:00:00.000Z"
);

describe("Notification email content", () => {
  it("builds an incident opening email", () => {
    const email = buildNotificationEmail({
      kind: "INCIDENT_OPENED",
      monitorName: "Payment API",
      occurredAt,
    });

    expect(email.subject).toContain(
      "Incident detected"
    );

    expect(email.subject).toContain(
      "Payment API"
    );

    expect(email.text).toContain(
      "Incident: Open"
    );
  });

  it("builds an incident recovery email", () => {
    const email = buildNotificationEmail({
      kind: "INCIDENT_RESOLVED",
      monitorName: "Payment API",
      occurredAt,
    });

    expect(email.subject).toContain(
      "Incident resolved"
    );

    expect(email.text).toContain(
      "Incident: Resolved"
    );
  });

  it("formats notification dates in UTC", () => {
    const email = buildNotificationEmail({
      kind: "INCIDENT_OPENED",
      monitorName: "Payment API",
      occurredAt,
    });

    expect(email.text).toContain("UTC");
  });

  it("rejects invalid dates", () => {
    expect(() =>
      buildNotificationEmail({
        kind: "INCIDENT_OPENED",
        monitorName: "Payment API",
        occurredAt: new Date("invalid"),
      })
    ).toThrow("Invalid notification date");
  });

  it("rejects empty monitor names", () => {
    expect(() =>
      buildNotificationEmail({
        kind: "INCIDENT_OPENED",
        monitorName: " ",
        occurredAt,
      })
    ).toThrow("Monitor name is required");
  });

  it("removes line breaks from email subjects", () => {
    const email = buildNotificationEmail({
      kind: "INCIDENT_OPENED",
      monitorName: "Payment\r\nAPI",
      occurredAt,
    });

    expect(email.subject).not.toMatch(
      /[\r\n]/
    );

    expect(email.subject).toContain(
      "Payment API"
    );
  });
});