import "server-only";

import { ObjectId } from "mongodb";
import {
  connectMongoClient,
} from "@/lib/mongodb";
import { auth } from "@/auth";

export async function getConnectedProviders() {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("Unauthorized");
  }

  const client = await connectMongoClient();

  const accounts = await client
    .db()
    .collection("accounts")
    .find(
      {
        userId: new ObjectId(session.user.id),
      },
      {
        projection: {
          _id: 0,
          provider: 1,
        },
      }
    )
    .toArray();

  return accounts.map((account) => account.provider as string);
}