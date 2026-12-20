export type DatabaseErrorCategory =
  | "TRANSIENT"
  | "PERMANENT"
  | "UNKNOWN";

const TRANSIENT_ERROR_NAMES = new Set([
  "MongoNetworkError",
  "MongoNetworkTimeoutError",
  "MongoServerSelectionError",
  "MongooseServerSelectionError",
  "MongoPoolClearedError",
  "PoolClearedOnNetworkError",
]);

const PERMANENT_ERROR_NAMES = new Set([
  "ValidationError",
  "CastError",
  "StrictModeError",
  "MongoParseError",
  "MongoInvalidArgumentError",
  "MongoCompatibilityError",
]);

const PERMANENT_ERROR_CODES = new Set([
  2,     // BadValue
  13,    // Unauthorized
  18,    // AuthenticationFailed
  121,   // DocumentValidationFailure
  11000, // DuplicateKey
]);

export function classifyDatabaseError(
  error: unknown
): DatabaseErrorCategory {
  if (
    typeof error !== "object" ||
    error === null
  ) {
    return "UNKNOWN";
  }

  const candidate = error as {
    name?: unknown;
    code?: unknown;
  };

  // 1. Check permanent database error codes.

  if (
    typeof candidate.code === "number" &&
    PERMANENT_ERROR_CODES.has(candidate.code)
  ) {
    return "PERMANENT";
  }

  // 2. Check permanent error names.

  if (
    typeof candidate.name === "string" &&
    PERMANENT_ERROR_NAMES.has(candidate.name)
  ) {
    return "PERMANENT";
  }

  // 3. Check potentially temporary errors.

  if (
    typeof candidate.name === "string" &&
    TRANSIENT_ERROR_NAMES.has(candidate.name)
  ) {
    return "TRANSIENT";
  }

  // 4. Unknown errors are not retried by default.

  return "UNKNOWN";
}