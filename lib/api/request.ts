import { AppError } from "@/lib/errors";

const MAX_REQUEST_BYTES = 128 * 1024;

export async function readJsonBody(
  request: Request
): Promise<unknown> {
  const contentType = request.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();

  if (contentType !== "application/json") {
    throw new AppError(
      "UNSUPPORTED_MEDIA_TYPE",
      "Content-Type must be application/json",
      415
    );
  }

  const contentLength = request.headers.get(
    "content-length"
  );

  if (
    contentLength &&
    Number(contentLength) > MAX_REQUEST_BYTES
  ) {
    throw new AppError(
      "PAYLOAD_TOO_LARGE",
      "Request body is too large",
      413
    );
  }

  if (!request.body) {
    throw new AppError(
      "INVALID_JSON",
      "Request body is required",
      400
    );
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      totalBytes += value.byteLength;

      if (totalBytes > MAX_REQUEST_BYTES) {
        await reader.cancel();

        throw new AppError(
          "PAYLOAD_TOO_LARGE",
          "Request body is too large",
          413
        );
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  try {
    const body = Buffer.concat(chunks).toString("utf8");

    return JSON.parse(body);
  } catch {
    throw new AppError(
      "INVALID_JSON",
      "Invalid JSON request body",
      400
    );
  }
}