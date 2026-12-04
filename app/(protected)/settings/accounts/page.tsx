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

export default async function ConnectedAccountsPage() {
  const connectedProviders = await getConnectedProviders();

  return (
    <div className="space-y-8">
      {/* Page heading */}
      <div>
        <Link
          href="/settings"
          className="mb-6 inline-flex items-center gap-2 text-sm text-slate-400 transition hover:text-cyan-400"
        >
          <ArrowLeft size={16} />
          Back to settings
        </Link>

        <p className="mb-2 text-sm font-medium text-cyan-400">
          AUTHENTICATION
        </p>

        <h1 className="text-3xl font-semibold tracking-tight">
          Connected accounts
        </h1>

        <p className="mt-2 text-sm text-slate-400">
          Manage the authentication providers linked to
          your TracePoint account.
        </p>
      </div>

      {/* Providers */}
      <section className="rounded-2xl border border-white/10 bg-[#0d1526]">
        <div className="border-b border-white/10 p-6">
          <h2 className="text-lg font-semibold">
            Authentication providers
          </h2>

          <p className="mt-1 text-sm text-slate-400">
            View your connected sign-in methods.
          </p>
        </div>

        <div className="space-y-4 p-6">
          {providers.map((provider) => {
            const Icon = provider.icon;

            const isConnected = connectedProviders.includes(
              provider.id
            );

            return (
              <div
                key={provider.id}
                className="flex flex-wrap items-center gap-4 rounded-xl border border-white/10 bg-[#080d19] p-5"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/5 text-white">
                  <Icon size={24} />
                </div>

                <div className="min-w-0 flex-1">
                  <h3 className="font-medium">
                    {provider.name}
                  </h3>

                  <p className="mt-1 text-xs text-slate-400">
                    {provider.description}
                  </p>
                </div>

                {isConnected ? (
                  <span className="inline-flex items-center gap-2 rounded-full bg-emerald-400/10 px-3 py-2 text-xs font-medium text-emerald-400">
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
      className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-cyan-400/20 bg-cyan-400/10 px-4 py-2 text-xs font-medium text-cyan-400 transition hover:bg-cyan-400/20"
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
      <div className="flex items-start gap-4 rounded-xl border border-cyan-400/10 bg-cyan-400/5 p-5">
        <ShieldCheck
          size={22}
          className="shrink-0 text-cyan-400"
        />

        <div>
          <h3 className="text-sm font-medium text-cyan-400">
            Secure account linking
          </h3>

          <p className="mt-2 text-xs leading-6 text-slate-400">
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