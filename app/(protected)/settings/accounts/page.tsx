import Link from "next/link";
import {
  ArrowLeft,
  GitBranch,
  Globe,
  CheckCircle2,
  ShieldCheck,
  Link2,
} from "lucide-react";
import { getConnectedProviders } from "@/lib/accounts";
import { connectAccountAction } from "@/actions/auth";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import {
  getServerSession,
} from "@/lib/security/server-session";
export const metadata = {
  title: "Connected accounts",
  description:
    "Manage your connected authentication providers.",
};
const providers = [
  {
    id: "google",
    name: "Google",
    description: "Sign in using your Google account.",
    icon: Globe,
  },
  {
    id: "github",
    name: "GitHub",
    description: "Sign in using your GitHub account.",
    icon: GitBranch,
  },
];

async function ConnectedAccountsContent() {
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  const connectedProviders =
    await getConnectedProviders();

  return (
    <div className="space-y-6">
      {/* Page heading */}
      <div>
        <Link
          href="/settings"
          className="mb-6 inline-flex items-center gap-2 text-sm text-tp-muted transition hover:text-tp-accent-hover"
        >
          <ArrowLeft size={16} />
          Back to settings
        </Link>

        <p className="mb-2 text-sm font-medium text-tp-accent">
          AUTHENTICATION
        </p>

        <h1 className="text-3xl font-semibold tracking-tight">
          Connected accounts
        </h1>

        <p className="mt-2 text-sm text-tp-muted">
          Manage the authentication providers linked to
          your TracePoint account.
        </p>
      </div>

      {/* Providers */}
      <section className="rounded-2xl border border-tp-border bg-tp-surface">
        <div className="border-b border-tp-border p-5">
          <h2 className="text-lg font-semibold">
            Authentication providers
          </h2>

          <p className="mt-1 text-sm text-tp-muted">
            View your connected sign-in methods.
          </p>
        </div>

        <div className="space-y-3 p-5">
          {providers.map((provider) => {
            const Icon = provider.icon;

            const isConnected = connectedProviders.includes(
              provider.id
            );

            return (
              <div
                key={provider.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-tp-border bg-tp-canvas p-4 sm:gap-4"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-tp-elevated/50 text-tp-text">
                  <Icon size={24} />
                </div>

                <div className="min-w-0 flex-1">
                  <h3 className="font-medium">
                    {provider.name}
                  </h3>

                  <p className="mt-1 text-xs text-tp-muted">
                    {provider.description}
                  </p>
                </div>

                {isConnected ? (
                  <span className="inline-flex items-center gap-2 rounded-full bg-tp-healthy/10 px-3 py-2 text-xs font-medium text-tp-healthy">
                    <CheckCircle2 size={14} />
                    Connected
                  </span>
             ) : (
  <form action={connectAccountAction}>
    <input
      type="hidden"
      name="provider"
      value={provider.id}
    />

    <button
      type="submit"
      className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-tp-accent/20 bg-tp-accent/10 px-4 py-2 text-xs font-medium text-tp-accent transition hover:bg-tp-accent/20"
    >
      <Link2 size={15} />
      Connect
    </button>
  </form>
)}
              </div>
            );
          })}
        </div>
      </section>

      {/* Security information */}
      <div className="flex items-start gap-4 rounded-xl border border-tp-accent/10 bg-tp-accent/5 p-5">
        <ShieldCheck
          size={22}
          className="shrink-0 text-tp-accent"
        />

        <div>
          <h3 className="text-sm font-medium text-tp-accent">
            Secure account linking
          </h3>

          <p className="mt-2 text-xs leading-6 text-tp-muted">
            Connected providers allow you to access the same
            TracePoint account using different sign-in methods.
            Accounts are not automatically linked based on
            matching email addresses.
          </p>
        </div>
      </div>
    </div>
  );
}

function ConnectedAccountsSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading connected accounts"
      className="space-y-4 motion-safe:animate-pulse"
    >
      <div className="h-8 w-48 rounded bg-tp-elevated" />

      <div className="space-y-4 rounded-xl border border-tp-border bg-tp-surface p-5">
        <div className="h-20 rounded-lg bg-tp-elevated" />
        <div className="h-20 rounded-lg bg-tp-elevated" />
      </div>

      <div className="h-24 rounded-xl bg-tp-surface" />
    </div>
  );
}

export default function ConnectedAccountsPage() {
  return (
    <Suspense fallback={<ConnectedAccountsSkeleton />}>
      <ConnectedAccountsContent />
    </Suspense>
  );
}