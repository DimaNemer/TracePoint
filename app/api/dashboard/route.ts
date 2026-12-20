import { auth } from "@/auth";

import {
  apiSuccess,
  apiError,
} from "@/lib/api/response";

import {
  handleApiError,
} from "@/lib/api/error-handler";

import {
  getDashboardAnalytics,
} from "@/lib/services/analytics.service";

import {
  analyticsQuerySchema,
} from "@/lib/validation/history";

export async function GET(request: Request) {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return apiError(
        "UNAUTHORIZED",
        "Authentication is required",
        401
      );
    }

    const query = analyticsQuerySchema.parse(
      Object.fromEntries(
        new URL(request.url).searchParams
      )
    );

    const result = await getDashboardAnalytics(
      session.user.id,
      query.period
    );

    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}