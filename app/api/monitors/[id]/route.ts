import { auth } from "@/auth";

import { deleteMonitor } from "@/lib/services/monitor.service";
import { apiSuccess, apiError } from "@/lib/api/response";
import { handleApiError } from "@/lib/api/error-handler";
import {
  updateMonitor,
} from "@/lib/services/monitor-edit.service";

import {
  readJsonBody,
} from "@/lib/api/request";
import { validateRequestOrigin } from "@/lib/api/origin";
type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function DELETE(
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

    const result = await deleteMonitor(
      session.user.id,
      id
    );

    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}
export async function PATCH(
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

    const input = await readJsonBody(request);

    const result = await updateMonitor(
      session.user.id,
      id,
      input
    );

    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}