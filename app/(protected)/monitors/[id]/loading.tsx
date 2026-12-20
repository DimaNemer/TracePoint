export default function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading monitor details"
      className="space-y-5 motion-safe:animate-pulse"
    >
      <div className="flex items-center gap-4">
        <div className="h-16 w-16 rounded-xl bg-tp-elevated/50" />

        <div className="space-y-3">
          <div className="h-6 w-48 rounded bg-tp-elevated" />
          <div className="h-4 w-36 rounded bg-tp-elevated/50" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className="space-y-4 rounded-xl border border-tp-border bg-tp-surface p-5"
          >
            <div className="h-4 w-24 rounded bg-tp-elevated" />
            <div className="h-6 w-16 rounded bg-tp-elevated/50" />
          </div>
        ))}
      </div>

      <div className="space-y-4 rounded-xl border border-tp-border bg-tp-surface p-5">
        <div className="h-5 w-40 rounded bg-tp-elevated" />

        {Array.from({ length: 7 }, (_, index) => (
          <div
            key={index}
            className="flex justify-between gap-4"
          >
            <div className="h-4 w-28 rounded bg-tp-elevated/50" />
            <div className="h-4 w-24 rounded bg-tp-elevated/50" />
          </div>
        ))}
      </div>

      <div className="h-72 rounded-xl bg-tp-surface" />

      <div className="h-52 rounded-xl bg-tp-surface" />
    </div>
  );
}