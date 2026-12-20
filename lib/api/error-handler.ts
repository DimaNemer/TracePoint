import { ZodError } from "zod";

import { AppError } from "@/lib/errors";
import { UnsafeUrlError } from "@/lib/security/ssrf";
import { apiError } from "./response";

export function handleApiError(error: unknown) {
  if (error instanceof ZodError) {
    return apiError(
      "VALIDATION_ERROR",
     "Invalid request parameters",
      400
    );
  }

  if (error instanceof UnsafeUrlError) {
    return apiError(
      "UNSAFE_URL",
      error.message,
      400
    );
  }

  if (error instanceof AppError) {
    return apiError(
      error.code,
      error.message,
      error.statusCode
    );
  }

  console.error("Unexpected API error", {
    type: error instanceof Error
      ? error.name
      : "UnknownError",
  });

  return apiError(
    "INTERNAL_SERVER_ERROR",
    "An unexpected error occurred",
    500
  );
}