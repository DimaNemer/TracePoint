export const DISPATCH_SAFETY_MARGIN_MS = 5000;

export const CHECK_INTERVAL_MS = 5 * 60 * 1000;

export const REQUEST_TIMEOUT_MS = 10 * 1000;

export const MAX_MONITORS_PER_USER = 10;

export const MAX_CONCURRENT_CHECKS = 5;

export const INCIDENT_FAILURE_THRESHOLD = 2;

export const CHECK_RETENTION_DAYS = 90;

export const SCHEDULER_BATCH_SIZE = 50;

export const SCHEDULER_POLL_INTERVAL_MS = 5000;

export const MAX_MISSED_SLOTS_PER_MONITOR = 100;
export const CHECK_LEASE_DURATION_MS = 30 * 1000;
export const WORKER_LOCK_ID = "monitoring-worker";

export const WORKER_LEASE_DURATION_MS = 60 * 1000;

export const WORKER_HEARTBEAT_INTERVAL_MS = 10 * 1000;

export const MAX_CHECKS_PER_CYCLE = 50;