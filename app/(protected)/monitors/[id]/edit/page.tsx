import { Suspense } from "react";
import Link from "next/link";

import {
  redirect,
  notFound,
} from "next/navigation";

import { ArrowLeft } from "lucide-react";

import {
  getServerSession,
} from "@/lib/security/server-session";

import {
  getMonitorForEdit,
} from "@/lib/services/monitor-edit.service";

import EditMonitorForm from
  "@/components/monitors/edit-monitor-form";

export const metadata = {
  title: "Edit Monitor",
  robots: {
    index: false,
    follow: false,
  },
};

type PageProps = {
  params: Promise<{
    id: string;
  }>;
};

async function EditMonitorContent({
  params,
}: PageProps) {
 const session = await getServerSession();

  if (!session?.user?.id) {
    redirect("/sign-in");
  }

  const { id } = await params;

  const monitor = await getMonitorForEdit(
    session.user.id,
    id
  );

  if (!monitor) {
    notFound();
  }

  return (
    <EditMonitorForm
      key={`${monitor.id}-${monitor.settingsVersion}`}
      monitor={monitor}
    />
  );
}

function EditSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading monitor settings"
      className="max-w-3xl space-y-4 motion-safe:animate-pulse"
    >
      <div className="h-72 rounded-xl bg-tp-surface" />
      <div className="h-32 rounded-xl bg-tp-surface" />
    </div>
  );
}

export default function EditMonitorPage({
  params,
}: PageProps) {
  return (
    <div className="space-y-5">
      <Link
        href="/monitors"
        className="inline-flex items-center gap-2 text-sm text-tp-muted hover:text-tp-accent-hover"
      >
        <ArrowLeft size={17} />

        Back to monitors
      </Link>

      <div>
        <h1 className="text-2xl font-semibold text-tp-text sm:text-3xl">
          Edit Monitor
        </h1>

        <p className="mt-2 text-sm text-tp-muted">
          Update monitoring configuration and
          notification preferences.
        </p>
      </div>

      <Suspense fallback={<EditSkeleton />}>
        <EditMonitorContent params={params} />
      </Suspense>
    </div>
  );
}