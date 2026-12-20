export default function MonitorListSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading monitors"
      className="space-y-5 motion-safe:animate-pulse"
    >
      <span className="sr-only">
        Loading monitors...
      </span>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-tp-text sm:text-3xl">
            Monitors
          </h1>

          <p className="mt-2 text-sm text-tp-muted">
            Manage and track your API endpoints.
          </p>
        </div>
        <div className="h-10 w-36 rounded-lg bg-tp-elevated/50" />
      </div>

      <div className="rounded-xl border border-tp-border bg-tp-surface p-4">
        <div className="flex justify-between">
          <div className="h-4 w-32 rounded bg-tp-elevated" />
          <div className="h-4 w-12 rounded bg-tp-elevated" />
        </div>

        <div className="mt-4 h-2 rounded-full bg-tp-elevated" />

        <div className="mt-3 h-3 w-48 rounded bg-tp-elevated/50" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className="rounded-xl border border-tp-border bg-tp-surface p-5"
          >
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 shrink-0 rounded-lg bg-tp-elevated" />

              <div className="flex-1 space-y-2">
                <div className="h-4 w-2/3 rounded bg-tp-elevated" />
                <div className="h-3 w-1/2 rounded bg-tp-elevated/50" />
              </div>
            </div>

            <div className="mt-5 border-t border-tp-border pt-4">
              <div className="h-3 w-24 rounded bg-tp-elevated" />
            </div>

            <div className="mt-5 grid grid-cols-3 gap-4">
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="space-y-2">
                  <div className="h-3 rounded bg-tp-elevated/50" />
                  <div className="h-4 w-10 rounded bg-tp-elevated" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}