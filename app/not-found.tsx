import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-tp-canvas px-6 text-tp-text">
      <div className="max-w-md text-center">
        <p className="text-6xl font-semibold text-tp-accent">
          404
        </p>

        <h1 className="mt-5 text-2xl font-semibold">
          Page not found
        </h1>

        <p className="mt-3 text-sm leading-6 text-tp-muted">
          This page or resource does not exist,
          or is no longer available.
        </p>

        <Link
          href="/"
          className="mt-7 inline-flex rounded-lg bg-tp-accent px-5 py-3 text-sm font-semibold text-tp-canvas hover:bg-tp-accent-hover"
        >
          Return home
        </Link>
      </div>
    </main>
  );
}