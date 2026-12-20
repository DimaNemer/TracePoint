import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import {
  getServerSession,
} from "@/lib/security/server-session";

import DashboardShell from
  "@/components/dashboard/dashboard-shell";

export const instant = false;

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

type ProtectedLayoutProps = {
  children: React.ReactNode;
};

function WorkspaceLoading() {
  return (
    <div
      role="status"
      className="flex min-h-screen items-center justify-center bg-tp-canvas"
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="h-6 w-6 animate-spin rounded-full border-2 border-tp-border border-t-tp-accent"
        />

        <p className="text-sm text-tp-muted">
          Loading your workspace...
        </p>
      </div>
    </div>
  );
}

async function AuthenticatedWorkspace({
  children,
}: ProtectedLayoutProps) {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  return (
    <DashboardShell
      userName={session.user.name ?? "Developer"}
    >
      {children}
    </DashboardShell>
  );
}

export default function ProtectedLayout({
  children,
}: ProtectedLayoutProps) {
  return (
    <Suspense fallback={<WorkspaceLoading />}>
      <AuthenticatedWorkspace>
        {children}
      </AuthenticatedWorkspace>
    </Suspense>
  );
}