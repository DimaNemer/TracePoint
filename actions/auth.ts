"use server";

import { auth, signIn, signOut } from "@/auth";
import { redirect } from "next/navigation";
import { getConnectedProviders } from "@/lib/accounts";

export async function logoutAction() {
  await signOut({ redirectTo: "/sign-in" });
}

export async function connectAccountAction(formData: FormData) {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  const provider = formData.get("provider");

  if (provider !== "google" && provider !== "github") {
    throw new Error("Invalid authentication provider");
  }

  const connectedProviders = await getConnectedProviders();

  if (connectedProviders.includes(provider)) {
    redirect("/settings/accounts");
  }

  await signIn(provider, {
    redirectTo: "/settings/accounts",
  });
}