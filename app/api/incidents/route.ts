import { auth } from "@/auth";

import {
  getWorkspaceIncidents,
} from "@/lib/services/workspace-history.service";

import {
  workspaceIncidentQuerySchema,
} from "@/lib/validation/history";

import {
  apiSuccess,
  apiError,
} from "@/lib/api/response";

import {
  handleApiError,
} from "@/lib/api/error-handler";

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

    const searchParams =
      new URL(request.url).searchParams;

    const query =
      workspaceIncidentQuerySchema.parse(
        Object.fromEntries(searchParams)
      );

    const incidents =
      await getWorkspaceIncidents(
        session.user.id,
        query
      );

    return apiSuccess(incidents);
  } catch (error) {
    return handleApiError(error);
  }
}