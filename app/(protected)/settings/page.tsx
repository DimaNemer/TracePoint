import { auth } from "@/auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  UserRound,
  Mail,
  ShieldCheck,
  Link2,
  ChevronRight,
} from "lucide-react";

export default async function SettingsPage() {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  const user = session.user;

  return (
    <div className="space-y-8">
      {/* Page heading */}
      <div>
        <p className="mb-2 text-sm font-medium text-cyan-400">
          SETTINGS
        </p>

        <h1 className="text-3xl font-semibold tracking-tight">
          Account settings
        </h1>

        <p className="mt-2 text-sm text-slate-400">
          Manage your personal information and authentication preferences.
        </p>
      </div>

      {/* Personal information */}
      <section className="rounded-2xl border border-white/10 bg-[#0d1526]">
        <div className="border-b border-white/10 p-6">
          <h2 className="text-lg font-semibold">
            Personal information
          </h2>

          <p className="mt-1 text-sm text-slate-400">
            Your TracePoint account details.
          </p>
        </div>

        <div className="space-y-6 p-6">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-cyan-400/20 bg-cyan-400/10 text-cyan-400">
              <UserRound size={30} />
            </div>

            <div className="min-w-0">
              <h3 className="break-words text-lg font-semibold">
                {user.name ?? "Developer"}
              </h3>

              <p className="break-all text-sm text-slate-400">
                {user.email ?? "No email available"}
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-[#080d19] p-4">
              <div className="mb-3 flex items-center gap-2 text-slate-400">
                <UserRound size={16} />
                <span className="text-sm">Full name</span>
              </div>

              <p className="break-words text-sm font-medium">
                {user.name ?? "Not provided"}
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#080d19] p-4">
              <div className="mb-3 flex items-center gap-2 text-slate-400">
                <Mail size={16} />
                <span className="text-sm">Email address</span>
              </div>

              <p className="break-all text-sm font-medium">
                {user.email ?? "Not provided"}
              </p>
            </div>
          </div>

          <p className="text-xs leading-6 text-slate-500">
            Your profile information is provided by your
            authentication provider.
          </p>
        </div>
      </section>

      {/* Authentication */}
      <section className="rounded-2xl border border-white/10 bg-[#0d1526]">
        <div className="border-b border-white/10 p-6">
          <h2 className="text-lg font-semibold">
            Authentication & Security
          </h2>

          <p className="mt-1 text-sm text-slate-400">
            Manage how you access your TracePoint account.
          </p>
        </div>

        <div className="space-y-4 p-6">
          <Link
            href="/settings/accounts"
            className="flex items-center gap-4 rounded-xl border border-white/10 p-4 transition hover:border-cyan-400/30 hover:bg-white/5"
          >
            <div className="rounded-xl bg-cyan-400/10 p-3 text-cyan-400">
              <Link2 size={22} />
            </div>

            <div className="flex-1">
              <h3 className="text-sm font-medium">
                Connected accounts
              </h3>

              <p className="mt-1 text-xs leading-5 text-slate-400">
                Manage your Google and GitHub connections.
              </p>
            </div>

            <ChevronRight
              size={20}
              className="shrink-0 text-slate-400"
            />
          </Link>

          <div className="flex items-start gap-3 rounded-xl border border-emerald-400/10 bg-emerald-400/5 p-4">
            <ShieldCheck
              size={20}
              className="shrink-0 text-emerald-400"
            />

            <div>
              <p className="text-sm font-medium text-emerald-400">
                OAuth authentication
              </p>

              <p className="mt-1 text-xs leading-5 text-slate-400">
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