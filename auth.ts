import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";

import { MongoDBAdapter } from "@auth/mongodb-adapter";
import { ObjectId } from "mongodb";

import {
  connectMongoClient,
} from "@/lib/mongodb";

import {
  getVerifiedNotificationEmail,
} from "@/lib/security/notification-email-verification";

export const {
  handlers,
  auth,
  signIn,
  signOut,
} = NextAuth({
  adapter: MongoDBAdapter(connectMongoClient),

  session: {
    strategy: "database",
  },

  providers: [
    GitHub({
      authorization: {
        params: {
          scope: "read:user user:email",
        },
      },
    }),

    Google,
  ],

  callbacks: {
    session({ session, user }) {
      session.user.id = user.id;

      return session;
    },
  },

  events: {
    // Initialize new accounts.
    async createUser({ user }) {
      if (!user.id) {
        throw new Error("User ID is missing");
      }

      const client = await connectMongoClient();

      await client
        .db()
        .collection("users")
        .updateOne(
          {
            _id: new ObjectId(user.id),
            monitorCount: {
              $exists: false,
            },
          },
          {
            $set: {
              monitorCount: 0,
            },
          }
        );
    },

    // Verify notification email after authentication.
    async signIn({ user, account, profile }) {
      if (
        !user.id ||
        !ObjectId.isValid(user.id) ||
        !user.email ||
        !account
      ) {
        return;
      }

      try {
        const verifiedEmail =
          await getVerifiedNotificationEmail({
            provider: account.provider,
            accountEmail: user.email,
            profile,
            accessToken: account.access_token,
          });

        const client = await connectMongoClient();

        const users = client
          .db()
          .collection("users");

        const filter = {
          _id: new ObjectId(user.id),
          email: user.email,
        };

        if (!verifiedEmail) {
          await users.updateOne(
            filter,
            {
              $unset: {
                notificationVerifiedEmail: "",
                notificationEmailVerifiedAt: "",
              },
            }
          );

          return;
        }

        await users.updateOne(
          filter,
          {
            $set: {
              notificationVerifiedEmail:
                verifiedEmail,

              notificationEmailVerifiedAt:
                new Date(),
            },
          }
        );
      } catch (error) {
        // Verification failures must not prevent login.
        console.warn(
          "Notification email verification failed",
          {
            provider: account.provider,
            error:
              error instanceof Error
                ? error.name
                : "UnknownError",
          }
        );
      }
    },
  },
});