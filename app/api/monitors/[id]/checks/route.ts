import { auth } from "@/auth";

import {
  apiSuccess,
  apiError,
} from "@/lib/api/response";

import {
  handleApiError,
} from "@/lib/api/error-handler";

import {
  getCheckHistory,
} from "@/lib/services/history.service";

import {
  historyQuerySchema,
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

    const query = historyQuerySchema.parse(
      Object.fromEntries(
        new URL(request.url).searchParams
      )
    );

    const result = await getCheckHistory(
      session.user.id,
      id,
      query
    );

    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}