
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  UserRound,
  Mail,
  ShieldCheck,
  Link2,
  ChevronRight,
} from "lucide-react";
import { Suspense } from "react";

import {
  getServerSession,
} from "@/lib/security/server-session";
export const metadata = {
  title: "Settings",
  description:
    "Manage your personal information and authentication preferences.",
};
async function SettingsContent() {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  const user = session.user;

  return (
    <div className="space-y-6">
      {/* Page heading */}
      <div>
        <p className="mb-2 text-sm font-medium text-tp-accent">
          SETTINGS
        </p>

        <h1 className="text-3xl font-semibold tracking-tight">
          Account settings
        </h1>

        <p className="mt-2 text-sm text-tp-muted">
          Manage your personal information and authentication preferences.
        </p>
      </div>

      {/* Personal information */}
      <section className="rounded-2xl border border-tp-border bg-tp-surface">
        <div className="border-b border-tp-border p-5">
          <h2 className="text-lg font-semibold">
            Personal information
          </h2>

          <p className="mt-1 text-sm text-tp-muted">
            Your TracePoint account details.
          </p>
        </div>

        <div className="space-y-5 p-5">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-tp-accent/20 bg-tp-accent/10 text-tp-accent">
              <UserRound size={30} />
            </div>

            <div className="min-w-0">
              <h3 className="break-words text-lg font-semibold">
                {user.name ?? "Developer"}
              </h3>

              <p className="break-all text-sm text-tp-muted">
                {user.email ?? "No email available"}
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-tp-border bg-tp-canvas p-4">
              <div className="mb-3 flex items-center gap-2 text-tp-muted">
                <UserRound size={16} />
                <span className="text-sm">Full name</span>
              </div>

              <p className="break-words text-sm font-medium">
                {user.name ?? "Not provided"}
              </p>
            </div>

            <div className="rounded-xl border border-tp-border bg-tp-canvas p-4">
              <div className="mb-3 flex items-center gap-2 text-tp-muted">
                <Mail size={16} />
                <span className="text-sm">Email address</span>
              </div>

              <p className="break-all text-sm font-medium">
                {user.email ?? "Not provided"}
              </p>
            </div>
          </div>

          <p className="text-xs leading-6 text-tp-subtle">
            Your profile information is provided by your
            authentication provider.
          </p>
        </div>
      </section>

      {/* Authentication */}
      <section className="rounded-2xl border border-tp-border bg-tp-surface">
        <div className="border-b border-tp-border p-5">
          <h2 className="text-lg font-semibold">
            Authentication & Security
          </h2>

          <p className="mt-1 text-sm text-tp-muted">
            Manage how you access your TracePoint account.
          </p>
        </div>

        <div className="space-y-3 p-5">
          <Link
            href="/settings/accounts"
            className="flex items-center gap-4 rounded-xl border border-tp-border p-4 transition hover:border-tp-accent/30 hover:bg-tp-elevated/50"
          >
            <div className="rounded-xl bg-tp-accent/10 p-3 text-tp-accent">
              <Link2 size={22} />
            </div>

            <div className="flex-1">
              <h3 className="text-sm font-medium">
                Connected accounts
              </h3>

              <p className="mt-1 text-xs leading-5 text-tp-muted">
                Manage your Google and GitHub connections.
              </p>
            </div>

            <ChevronRight
              size={20}
              className="shrink-0 text-tp-muted"
            />
          </Link>

          <div className="flex items-start gap-3 rounded-xl border border-tp-healthy/10 bg-tp-healthy/5 p-4">
            <ShieldCheck
              size={20}
              className="shrink-0 text-tp-healthy"
            />

            <div>
              <p className="text-sm font-medium text-tp-healthy">
                OAuth authentication
              </p>

              <p className="mt-1 text-xs leading-5 text-tp-muted">
                TracePoint uses Google and GitHub for
                authentication without storing your provider
                passwords.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-label="Loading settings"
          className="animate-pulse space-y-4"
        >
          <div className="h-8 w-40 rounded bg-tp-elevated" />

          <div className="h-40 rounded-xl border border-tp-border bg-tp-surface" />

          <div className="h-32 rounded-xl border border-tp-border bg-tp-surface" />
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}