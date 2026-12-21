import { auth } from "@/auth";

import {
  createMonitor,
  getMonitors,
} from "@/lib/services/monitor.service";
import { apiSuccess, apiError } from "@/lib/api/response";
import { handleApiError } from "@/lib/api/error-handler";
import { readJsonBody } from "@/lib/api/request";
import { validateRequestOrigin } from "@/lib/api/origin";

export async function POST(request: Request) {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return apiError(
        "UNAUTHORIZED",
        "Authentication is required",
        401
      );
    }

    const originError = validateRequestOrigin(request);

    if (originError) {
      return originError;
    }

    const input = await readJsonBody(request);

    const monitor = await createMonitor(
      session.user.id,
      input
    );

    return apiSuccess(monitor, 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function GET() {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return apiError(
        "UNAUTHORIZED",
        "Authentication is required",
        401
      );
    }

    const monitors = await getMonitors(
      session.user.id
    );

    return apiSuccess(monitors);
  } catch (error) {
    return handleApiError(error);
  }
}