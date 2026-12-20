import { auth } from "@/auth";

import {
  apiSuccess,
  apiError,
} from "@/lib/api/response";

import {
  handleApiError,
} from "@/lib/api/error-handler";

import {
  getMonitorAnalytics,
} from "@/lib/services/analytics.service";

import {
  analyticsQuerySchema,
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

    const query = analyticsQuerySchema.parse(
      Object.fromEntries(
        new URL(request.url).searchParams
      )
    );

    const result = await getMonitorAnalytics(
      session.user.id,
      id,
      query.period
    );

    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}