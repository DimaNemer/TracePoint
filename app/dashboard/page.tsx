
import { redirect } from "next/navigation";
import { auth, signIn, signOut } from "@/auth";
export const instant = false;

export default async function DashboardPage() {
  const session = await auth();

  if (!session?.user) {
    redirect("/sign-in");
  }

  return (
    <main>
      <h1>TracePoint Dashboard</h1>
      <p>Welcome, {session.user.name}!</p>
<form
  action={async () => {
    "use server";
    await signIn("github", {
      redirectTo: "/dashboard",
    });
  }}
>
  <button type="submit">Connect GitHub</button>
</form>
      <form
        action={async () => {
          "use server";
          await signOut({ redirectTo: "/sign-in" });
        }}
      >
        <button type="submit">Sign Out</button>
      </form>
    </main>
  );
}