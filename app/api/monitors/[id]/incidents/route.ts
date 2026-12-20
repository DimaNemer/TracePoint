import { auth } from "@/auth";

import {
  apiSuccess,
  apiError,
} from "@/lib/api/response";

import {
  handleApiError,
} from "@/lib/api/error-handler";

import {
  getIncidentHistory,
} from "@/lib/services/history.service";

import {
  incidentHistoryQuerySchema,
} from "@/lib/validation/history";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(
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

    const { id } = await params;

    const query =
      incidentHistoryQuerySchema.parse(
        Object.fromEntries(
          new URL(request.url).searchParams
        )
      );

    const result = await getIncidentHistory(
      session.user.id,
      id,
      query
    );

    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}