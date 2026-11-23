import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";

export const runtime = "nodejs";

export async function GET() {
  try {
    const client = await clientPromise;

    await client.db("tracepoint").command({ ping: 1 });

    return NextResponse.json({
      message: "Auth.js MongoDB connection successful",
    });
  } catch (error) {
    console.error("MongoDB driver test failed:", error);

    return NextResponse.json(
      { error: "MongoDB driver connection failed" },
      { status: 500 }
    );
  }
}