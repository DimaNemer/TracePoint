import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { Activity, Plus } from "lucide-react";
import Link from "next/link";
import { getMonitors } from "@/lib/services/monitor.service";
import MonitorCard from "./monitor-card";

const MAX_MONITORS = 10;

export default async function MonitorList() {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  const monitors = await getMonitors(session.user.id);

  const count = monitors.length;
  const isLimitReached = count >= MAX_MONITORS;
  const capacity = Math.min(
    (count / MAX_MONITORS) * 100,
    100
  );

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-tp-text sm:text-3xl">
            Monitors
          </h1>

          <p className="mt-2 text-sm text-tp-muted">
            Manage and track your API endpoints.
          </p>
        </div>

  {isLimitReached ? (
    <button
      type="button"
      disabled
      title="Monitor limit reached"
      className="flex w-fit cursor-not-allowed items-center gap-2 rounded-lg bg-tp-accent px-4 py-2.5 text-sm font-semibold text-tp-canvas opacity-50"
    >
      <Plus size={18} />
      Add Monitor
    </button>
  ) : (
    <Link
      href="/monitors/new"
      className="flex w-fit items-center gap-2 rounded-lg bg-tp-accent px-4 py-2.5 text-sm font-semibold text-tp-canvas transition-colors hover:bg-tp-accent-hover"
    >
      <Plus size={18} />
      Add Monitor
    </Link>
  )}
</div>

      <div className="rounded-xl border border-tp-border bg-tp-surface p-4">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-tp-muted">
            Monitor capacity
          </p>

          <span className="text-sm font-semibold text-tp-text">
            {count} / {MAX_MONITORS}
          </span>
        </div>

        <div
          role="progressbar"
          aria-label="Monitor capacity"
          aria-valuemin={0}
          aria-valuemax={MAX_MONITORS}
          aria-valuenow={Math.min(count, MAX_MONITORS)}
          className="mt-3 h-2 overflow-hidden rounded-full bg-tp-elevated/50"
        >
          <div
            className="h-full rounded-full bg-tp-accent"
            style={{ width: `${capacity}%` }}
          />
        </div>

        <p className="mt-2 text-xs text-tp-muted">
          {isLimitReached
            ? "You've reached your monitor limit."
            : `You can add ${MAX_MONITORS - count} more monitors.`}
        </p>
      </div>

      {monitors.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-tp-border px-6 py-16 text-center">
          <div className="rounded-full bg-tp-accent/10 p-4 text-tp-accent">
            <Activity size={32} />
          </div>

          <h2 className="mt-5 text-lg font-semibold text-tp-text">
            No monitors yet
          </h2>

          <p className="mt-2 max-w-sm text-sm text-tp-muted">
            Add your first API endpoint to start tracking
            its availability and response time.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {monitors.map((monitor) => (
            <MonitorCard
              key={monitor.id}
              monitor={monitor}
            />
          ))}
        </div>
      )}
    </section>
  );
}