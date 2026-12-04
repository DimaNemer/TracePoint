import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import { MongoDBAdapter } from "@auth/mongodb-adapter";
import clientPromise from "@/lib/mongodb";

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: MongoDBAdapter(clientPromise),

  session: {
    strategy: "database",
  },

  providers: [GitHub, Google],

  callbacks: {
    session({ session, user }) {
      session.user.id = user.id;
      return session;
    },
  },
});