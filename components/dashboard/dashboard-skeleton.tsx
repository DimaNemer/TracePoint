export default function DashboardSkeleton() {
  return (
    <div
      className="animate-pulse space-y-6"
      role="status"
      aria-label="Loading dashboard"
    >
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map(
          (_, index) => (
            <div
              key={index}
              className="rounded-2xl border border-tp-border bg-tp-surface p-5"
            >
              <div className="h-4 w-28 rounded bg-tp-elevated" />

              <div className="mt-4 h-8 w-20 rounded bg-tp-elevated" />

              <div className="mt-3 h-3 w-36 rounded bg-tp-elevated" />
            </div>
          )
        )}
      </div>

      <div className="h-80 rounded-2xl border border-tp-border bg-tp-surface" />
    </div>
  );
}