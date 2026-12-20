import { CHECK_RETENTION_DAYS } from "./constants";

export function calculateExpiration(
  completedAt: Date
): Date {
  return new Date(
    completedAt.getTime() +
      CHECK_RETENTION_DAYS * 24 * 60 * 60 * 1000
  );
}