import { auth } from "@/auth";

import { changeMonitorStatus } from "@/lib/services/monitor.service";
import { apiSuccess, apiError } from "@/lib/api/response";
import { handleApiError } from "@/lib/api/error-handler";
import { validateRequestOrigin } from "@/lib/api/origin";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(
  request: Request,
  { params }: RouteContext
) {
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

    const { id } = await params;

    const monitor = await changeMonitorStatus(
      session.user.id,
      id,
      "pause"
    );

    return apiSuccess(monitor);
  } catch (error) {
    return handleApiError(error);
  }
}