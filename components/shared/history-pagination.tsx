import Link from "next/link";

import {
  ArrowLeft,
  ArrowRight,
} from "lucide-react";

type HistoryPaginationProps = {
  pathname: string;
  query: Record<string, string>;
  cursorKey: string;
  nextCursor: string | null;
};

export default function HistoryPagination({
  pathname,
  query,
  cursorKey,
  nextCursor,
}: HistoryPaginationProps) {
  const currentCursor = query[cursorKey];

  function createHref(cursor?: string) {
    const params = new URLSearchParams(query);

    if (cursor) {
      params.set(cursorKey, cursor);
    } else {
      params.delete(cursorKey);
    }

    const search = params.toString();

    return search
      ? `${pathname}?${search}`
      : pathname;
  }

  if (!currentCursor && !nextCursor) {
    return null;
  }

  const buttonClasses =
    "inline-flex items-center gap-2 rounded-lg " +
    "border border-tp-border px-4 py-2 text-sm " +
    "text-tp-muted transition-colors " +
    "hover:border-tp-accent/40 hover:text-tp-accent-hover";

  return (
    <nav
      aria-label="History pagination"
      className="mt-3 flex flex-wrap items-center justify-end gap-2"
    >
      {currentCursor && (
        <Link
          href={createHref()}
          className={buttonClasses}
          scroll={false}
        >
          <ArrowLeft size={15} />

          Newest
        </Link>
      )}

      {nextCursor && (
        <Link
          href={createHref(nextCursor)}
          className={buttonClasses}
          scroll={false}
        >
          Older results

          <ArrowRight size={15} />
        </Link>
      )}
    </nav>
  );
}