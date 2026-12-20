import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, AlertCircle } from "lucide-react";

import { auth } from "@/auth";
import { getMonitors } from "@/lib/services/monitor.service";
import CreateMonitorForm from "@/components/monitors/create-monitor-form";

export const metadata = {
  title: "Create Monitor | TracePoint",
  description: "Configure a new API endpoint monitor.",
};

async function MonitorCreationContent() {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  const monitors = await getMonitors(session.user.id);

  if (monitors.length >= 10) {
    return (
      <div className="max-w-3xl rounded-xl border border-tp-accent/20 bg-tp-surface p-8">
        <AlertCircle
          size={30}
          className="text-tp-accent"
        />

        <h2 className="mt-4 text-lg font-semibold text-tp-text">
          Monitor limit reached
        </h2>

        <p className="mt-2 text-sm text-tp-muted">
          You have reached the maximum of 10 monitors.
          Delete an existing monitor before creating another.
        </p>

        <Link
          href="/monitors"
          className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-tp-accent hover:text-tp-accent"
        >
          <ArrowLeft size={16} />
          Back to monitors
        </Link>
      </div>
    );
  }

  return <CreateMonitorForm />;
}

function FormSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading monitor configuration"
      className="max-w-3xl space-y-5 motion-safe:animate-pulse"
    >
      <div className="space-y-4 rounded-xl border border-tp-border bg-tp-surface p-5">
        <div className="h-5 w-40 rounded bg-tp-elevated" />

        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="space-y-2">
            <div className="h-3 w-28 rounded bg-tp-elevated" />
            <div className="h-12 rounded-lg bg-tp-elevated/50" />
          </div>
        ))}
      </div>

      <div className="h-24 rounded-xl bg-tp-surface" />
    </div>
  );
}

export default function NewMonitorPage() {
  return (
    <div className="space-y-5">
      <Link
        href="/monitors"
        className="inline-flex items-center gap-2 text-sm text-tp-muted transition-colors hover:text-tp-accent-hover"
      >
        <ArrowLeft size={17} />
        Back to monitors
      </Link>

      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-tp-text sm:text-3xl">
          Create Monitor
        </h1>

        <p className="mt-2 text-sm text-tp-muted">
          Configure an API endpoint to monitor its
          availability and performance.
        </p>
      </div>

      <Suspense fallback={<FormSkeleton />}>
        <MonitorCreationContent />
      </Suspense>
    </div>
  );
}