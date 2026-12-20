import { describe, expect, it } from "vitest";

import {
  calculateSchedule,
} from "../../lib/monitoring/schedule";

const date = (time: string) =>
  new Date(`2026-12-06T${time}Z`);

describe("calculateSchedule", () => {
  it("returns null when the monitor is not due", () => {
    const result = calculateSchedule(
      date("10:05:00"),
      date("10:00:00")
    );

    expect(result).toBeNull();
  });

  it("schedules a check at its exact due time", () => {
    const result = calculateSchedule(
      date("10:00:00"),
      date("10:00:00")
    );

    expect(result).toEqual({
      scheduledAt: date("10:00:00"),
      nextCheckAt: date("10:05:00"),
      missedCount: 0,
      firstMissedAt: null,
    });
  });

  it("preserves the schedule when execution is late", () => {
    const result = calculateSchedule(
      date("10:00:00"),
      date("10:02:00")
    );

    expect(result).toEqual({
      scheduledAt: date("10:00:00"),
      nextCheckAt: date("10:05:00"),
      missedCount: 0,
      firstMissedAt: null,
    });
  });

  it("identifies one missed slot", () => {
    const result = calculateSchedule(
      date("10:00:00"),
      date("10:05:00")
    );

    expect(result).toEqual({
      scheduledAt: date("10:05:00"),
      nextCheckAt: date("10:10:00"),
      missedCount: 1,
      firstMissedAt: date("10:00:00"),
    });
  });

  it("identifies multiple missed slots", () => {
    const result = calculateSchedule(
      date("10:00:00"),
      date("10:17:00")
    );

    expect(result).toEqual({
      scheduledAt: date("10:15:00"),
      nextCheckAt: date("10:20:00"),
      missedCount: 3,
      firstMissedAt: date("10:00:00"),
    });
  });

  it("handles long worker downtime", () => {
    const result = calculateSchedule(
      new Date("2026-12-05T10:00:00Z"),
      new Date("2026-12-06T10:00:00Z")
    );

    expect(result?.missedCount).toBe(288);

    expect(result?.scheduledAt).toEqual(
      date("10:00:00")
    );

    expect(result?.nextCheckAt).toEqual(
      date("10:05:00")
    );
  });

  it("handles scheduling across midnight", () => {
    const result = calculateSchedule(
      new Date("2026-12-05T23:55:00Z"),
      new Date("2026-12-06T00:02:00Z")
    );

    expect(result).toEqual({
      scheduledAt: date("00:00:00"),
      nextCheckAt: date("00:05:00"),
      missedCount: 1,
      firstMissedAt: new Date(
        "2026-12-05T23:55:00Z"
      ),
    });
  });

  it("rejects an invalid scheduling date", () => {
    expect(() =>
      calculateSchedule(
        new Date("invalid"),
        date("10:00:00")
      )
    ).toThrow(RangeError);
  });

  it("rejects an invalid current date", () => {
    expect(() =>
      calculateSchedule(
        date("10:00:00"),
        new Date("invalid")
      )
    ).toThrow(RangeError);
  });

  it("does not mutate the original dates", () => {
    const nextCheckAt = date("10:00:00");
    const now = date("10:17:00");

    calculateSchedule(nextCheckAt, now);

    expect(nextCheckAt).toEqual(date("10:00:00"));
    expect(now).toEqual(date("10:17:00"));
  });
});