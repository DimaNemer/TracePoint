import { auth } from "@/auth";

export default async function DashboardPage() {
  const session = await auth();

  return (
    <div className="space-y-8">
      <div>
        <p className="mb-2 text-sm font-medium text-cyan-400">
          DASHBOARD
        </p>

        <h1 className="text-3xl font-semibold tracking-tight">
          Welcome back, {session?.user?.name ?? "Developer"}!
        </h1>

        <p className="mt-3 text-slate-400">
          Here&apos;s an overview of your API monitoring workspace.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          "Total Monitors",
          "Healthy Monitors",
          "Open Incidents",
          "Average Uptime",
        ].map((label) => (
          <div
            key={label}
            className="rounded-2xl border border-white/10 bg-[#0d1526] p-6"
          >
            <p className="text-sm text-slate-400">{label}</p>
            <p className="mt-5 text-3xl font-semibold text-white">—</p>
            <p className="mt-2 text-xs text-slate-500">
              No monitoring data yet
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}