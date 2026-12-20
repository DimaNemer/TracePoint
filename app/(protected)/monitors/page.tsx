import { Suspense } from "react";

import MonitorList from "@/components/monitors/monitor-list";
import MonitorListSkeleton from "@/components/monitors/monitor-list-skeleton";

export const metadata = {
  title: "Monitors",
  description: "Manage your API endpoint monitors.",
};

export default function MonitorsPage() {
  return (
    <Suspense fallback={<MonitorListSkeleton />}>
      <MonitorList />
    </Suspense>
  );
}