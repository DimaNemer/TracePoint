import { signIn } from "@/auth";

export default function SignInPage() {
  return (
    <main className="grid min-h-screen bg-tp-canvas text-tp-text lg:grid-cols-2">
      {/* Left: Branding */}
      <section className="relative hidden overflow-hidden border-r border-tp-border bg-tp-surface p-8 lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -left-32 top-1/3 h-80 w-80 rounded-full bg-tp-accent/10 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-tp-accent text-tp-canvas">
            <span className="text-xl font-bold">T</span>
          </div>

          <span className="text-xl font-semibold tracking-tight">
            TracePoint
          </span>
        </div>

        <div className="relative mt-8 max-w-lg space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-tp-accent/20 bg-tp-accent/10 px-4 py-2 text-xs font-medium text-tp-accent">
            <span className="h-2 w-2 rounded-full bg-tp-accent" />
            API monitoring, made simple
          </div>

          <h1 className="text-4xl font-semibold leading-tight tracking-tight">
            Know when your APIs
            <span className="block text-tp-accent">need attention.</span>
          </h1>

          <p className="max-w-md text-base leading-7 text-tp-muted">
            Monitor uptime, track response times, and investigate incidents
            from one clear workspace.
          </p>

          {/* Decorative monitoring preview */}
          <div className="max-w-md rounded-2xl border border-tp-border bg-white/[0.04] p-4 shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">API Health</p>
                <p className="mt-1 text-xs text-tp-subtle">
                  Monitoring overview
                </p>
              </div>

              <span className="rounded-full bg-tp-healthy/10 px-3 py-1 text-xs text-tp-healthy">
                ● Operational
              </span>
            </div>

            <div className="flex h-20 items-end gap-2">
              {[42, 60, 48, 75, 58, 88, 65, 80, 55, 72, 62, 90].map(
                (height, index) => (
                  <div
                    key={index}
                    className="flex-1 rounded-t bg-tp-accent/60"
                    style={{ height: `${height}%` }}
                  />
                )
              )}
            </div>

            <p className="mt-4 text-xs text-tp-subtle">
              Illustrative dashboard preview
            </p>
          </div>
        </div>

      <p className="relative text-xs text-tp-subtle">
  © 2026 TracePoint
</p>
      </section>

      {/* Right: Authentication */}
      <section className="flex min-h-screen flex-col px-5 py-6 sm:px-10 sm:py-8 lg:px-14 xl:px-20">
        <div className="flex items-center gap-3 lg:hidden">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-tp-accent font-bold text-tp-canvas">
            T
          </div>

          <span className="text-lg font-semibold">TracePoint</span>
        </div>

        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-sm">
            <div className="mb-8">
              <span className="mb-4 inline-block text-sm font-medium text-tp-accent">
                WELCOME TO TRACEPOINT
              </span>

              <h2 className="text-3xl font-semibold tracking-tight">
                Welcome back
              </h2>

              <p className="mt-3 text-sm leading-6 text-tp-muted">
                Sign in to access your monitoring workspace.
              </p>
            </div>

            <div className="space-y-3">
              <form
                action={async () => {
                  "use server";
                  await signIn("google", {
                    redirectTo: "/dashboard",
                  });
                }}
              >
                <button
                  type="submit"
                  className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-xl border border-tp-border bg-white px-5 py-3.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tp-accent"
                >
                  <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6C44.4 38.03 46.98 31.88 46.98 24.55Z" />
                    <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.2A23.86 23.86 0 0 0 0 24c0 3.87.93 7.52 2.56 10.78l7.97-6.19Z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.17 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.97 6.19C6.51 42.62 14.62 48 24 48Z" />
                  </svg>
                  Continue with Google
                </button>
              </form>

              <form
                action={async () => {
                  "use server";
                  await signIn("github", {
                    redirectTo: "/dashboard",
                  });
                }}
              >
                <button
                  type="submit"
                  className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-xl border border-tp-border bg-tp-surface px-5 py-3.5 text-sm font-semibold text-tp-text transition hover:border-tp-border hover:bg-tp-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tp-accent"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden="true">
                    <path d="M12 .297a12 12 0 0 0-3.793 23.385c.6.111.82-.261.82-.577v-2.234c-3.338.726-4.043-1.416-4.043-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.09-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.108-.775.418-1.305.762-1.605-2.665-.304-5.467-1.333-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.536-1.524.117-3.176 0 0 1.008-.322 3.301 1.23a11.52 11.52 0 0 1 6.006 0c2.291-1.552 3.297-1.23 3.297-1.23.655 1.652.243 2.873.12 3.176.77.84 1.235 1.91 1.235 3.221 0 4.61-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.216.694.825.576A12.001 12.001 0 0 0 12 .297Z" />
                  </svg>
                  Continue with GitHub
                </button>
              </form>
            </div>

            <div className="mt-8 border-t border-tp-border pt-5">
              <p className="text-center text-xs leading-6 text-tp-subtle">
                Secure sign-in through Google or GitHub.
                <br />
                TracePoint never stores your provider password.
              </p>
            </div>
          </div>
        </div>

        <p className="text-center text-xs text-tp-subtle lg:text-right">
          Built for developers who care about reliability.
        </p>
      </section>
    </main>
  );
}