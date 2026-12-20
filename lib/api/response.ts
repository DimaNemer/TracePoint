import { NextResponse } from "next/server";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

export function apiSuccess<T>(
  data: T,
  status = 200
) {
  return NextResponse.json(
    { data },
    {
      status,
      headers,
    }
  );
}

export function apiError(
  code: string,
  message: string,
  status = 400
) {
  return NextResponse.json(
    {
      error: {
        code,
        message,
      },
    },
    {
      status,
      headers,
    }
  );
}