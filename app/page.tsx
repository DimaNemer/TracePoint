import type { Metadata } from "next";
import Link from "next/link";

import {
  Activity,
  ArrowRight,
  Bell,
  Clock,
  ShieldCheck,
} from "lucide-react";

import {
  site,
  isSiteIndexable,
} from "@/lib/site";

export const metadata: Metadata = {
  title: {
    absolute: "TracePoint — API Monitoring",
  },

  description: site.description,

  ...(isSiteIndexable && site.url
    ? {
        alternates: {
          canonical: "/",
        },
      }
    : {}),

  openGraph: {
    title: "TracePoint — API Monitoring",
    description: site.description,
    siteName: site.name,
    type: "website",
  },

  twitter: {
    card: "summary",
    title: "TracePoint — API Monitoring",
    description: site.description,
  },
};

const features = [
  {
    title: "Continuous monitoring",
    description:
      "Automatically execute endpoint checks through an independent background worker.",
    icon: Activity,
  },
  {
    title: "Performance analytics",
    description:
      "Explore uptime, response times, and historical monitoring results.",
    icon: Clock,
  },
  {
    title: "Incident detection",
    description:
      "Identify consecutive failures and receive notifications when incidents open or recover.",
    icon: Bell,
  },
  {
    title: "Secure architecture",
    description:
      "Protect monitoring requests with destination validation, encrypted configuration, and account isolation.",
    icon: ShieldCheck,
  },
];

const exampleChecks = [
  {
    name: "Payments API",
    method: "GET",
    status: "Healthy",
    responseTime: "124 ms",
    healthy: true,
  },
  {
    name: "Authentication API",
    method: "POST",
    status: "Healthy",
    responseTime: "218 ms",
    healthy: true,
  },
  {
    name: "Public API",
    method: "GET",
    status: "Unhealthy",
    responseTime: "HTTP 503",
    healthy: false,
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-tp-canvas text-tp-text">
      <header className="border-b border-tp-border">
        <nav
          aria-label="Main navigation"
          className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-6"
        >
          <Link
            href="/"
            className="flex items-center gap-3"
          >
            <Activity
              size={26}
              className="text-tp-accent"
              aria-hidden="true"
            />

            <span className="text-xl font-semibold">
              TracePoint
            </span>
          </Link>

          <Link
            href="/sign-in"
            className="rounded-lg border border-tp-border px-5 py-2.5 text-sm font-medium transition-colors hover:bg-tp-elevated"
          >
            Sign in
          </Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-14 sm:px-6 sm:py-16 lg:grid-cols-2 lg:gap-12 lg:py-20">
          <div>
            <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl lg:text-6xl">
              Know when your APIs are{" "}
              <span className="text-tp-accent">
                healthy.
              </span>
            </h1>

            <p className="mt-4 max-w-xl text-base leading-8 text-tp-muted sm:text-lg">
              Monitor endpoint availability, measure
              response times, and detect incidents
              automatically—even when your dashboard
              is closed.
            </p>

            <div className="mt-6 flex flex-wrap gap-4">
              <Link
                href="/dashboard"
                prefetch={false}
                className="inline-flex items-center gap-2 rounded-xl bg-tp-accent px-6 py-3.5 font-semibold text-tp-canvas transition-colors hover:bg-tp-accent-hover"
              >
                Open workspace
                <ArrowRight size={18} />
              </Link>

              <a
                href="#features"
                className="inline-flex items-center rounded-xl border border-tp-border px-6 py-3.5 font-medium transition-colors hover:bg-tp-elevated/50"
              >
                Explore features
              </a>
            </div>
          </div>

          <div className="rounded-2xl border border-tp-border bg-tp-surface p-4 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">
                Monitoring overview
              </h2>

              <span className="text-xs text-tp-muted">
                Example data
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-tp-elevated/50 p-4">
                <p className="text-sm text-tp-muted">
                  Healthy monitors
                </p>

                <p className="mt-2 text-3xl font-semibold text-tp-healthy">
                  2
                </p>
              </div>

              <div className="rounded-xl bg-tp-elevated/50 p-4">
                <p className="text-sm text-tp-muted">
                  Open incidents
                </p>

                <p className="mt-2 text-3xl font-semibold text-tp-unhealthy">
                  1
                </p>
              </div>
            </div>

            <ul className="mt-4 divide-y divide-tp-border">
              {exampleChecks.map((check) => (
                <li
                  key={check.name}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {check.name}
                    </p>

                    <p className="mt-1 text-xs text-tp-subtle">
                      {check.method}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p
                      className={`text-xs font-medium ${
                        check.healthy
                          ? "text-tp-healthy"
                          : "text-tp-unhealthy"
                      }`}
                    >
                      {check.status}
                    </p>

                    <p className="mt-1 text-xs text-tp-muted">
                      {check.responseTime}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section
          id="features"
          className="mx-auto max-w-7xl px-5 pb-20 sm:px-6"
        >
          <h2 className="text-3xl font-semibold tracking-tight">
            Built for API reliability
          </h2>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {features.map(
              ({ title, description, icon: Icon }) => (
                <article
                  key={title}
                  className="rounded-2xl border border-tp-border bg-tp-surface p-5"
                >
                  <Icon
                    size={25}
                    className="text-tp-accent"
                    aria-hidden="true"
                  />

                  <h3 className="mt-5 font-semibold">
                    {title}
                  </h3>

                  <p className="mt-3 text-sm leading-6 text-tp-muted">
                    {description}
                  </p>
                </article>
              )
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-tp-border">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-8">
          <span className="font-medium">
            TracePoint
          </span>

          <p className="text-sm text-tp-muted">
            API monitoring and incident management
          </p>
        </div>
      </footer>
    </div>
  );
}