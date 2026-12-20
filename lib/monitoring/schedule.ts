import { CHECK_INTERVAL_MS } from "./constants";

export type SchedulePlan = {
  scheduledAt: Date;
  nextCheckAt: Date;
  missedCount: number;
  firstMissedAt: Date | null;
};

export function calculateSchedule(
  nextCheckAt: Date,
  now: Date
): SchedulePlan | null {
  const nextTime = nextCheckAt.getTime();
  const currentTime = now.getTime();

  if (
    !Number.isFinite(nextTime) ||
    !Number.isFinite(currentTime)
  ) {
    throw new RangeError("Invalid scheduling date");
  }

  // The monitor is not due yet.
  if (nextTime > currentTime) {
    return null;
  }

  // Calculate how many older slots were missed.
  const missedCount = Math.floor(
    (currentTime - nextTime) / CHECK_INTERVAL_MS
  );

  // Identify the latest due slot.
  const scheduledTime =
    nextTime + missedCount * CHECK_INTERVAL_MS;

  return {
    scheduledAt: new Date(scheduledTime),

    nextCheckAt: new Date(
      scheduledTime + CHECK_INTERVAL_MS
    ),

    missedCount,

    firstMissedAt:
      missedCount > 0
        ? new Date(nextTime)
        : null,
  };
}