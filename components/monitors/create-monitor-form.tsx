"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import {
  AlertCircle,
  Loader2,
  LockKeyhole,
  ChevronDown,
} from "lucide-react";

const HTTP_METHODS = [
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
] as const;

type HttpMethod = (typeof HTTP_METHODS)[number];

const BODY_ALLOWED_METHODS = ["POST", "PUT", "PATCH"];

const inputClass =
  "w-full rounded-lg border border-tp-border bg-tp-canvas px-4 py-3 text-sm text-tp-text outline-none transition-colors placeholder:text-tp-subtle focus:border-tp-accent/60 disabled:opacity-50";

const labelClass =
  "mb-2 block text-sm font-medium text-tp-muted";

export default function CreateMonitorForm() {
  const router = useRouter();

  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [method, setMethod] = useState<HttpMethod>("GET");

  const [expectedStatuses, setExpectedStatuses] =
    useState("");

  const [headers, setHeaders] = useState("");
  const [body, setBody] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  const submissionLock = useRef(false);

  const allowsBody = BODY_ALLOWED_METHODS.includes(method);
const [
  emailNotificationsEnabled,
  setEmailNotificationsEnabled,
] = useState(false);
  function resetForm() {
  setName("");
  setUrl("");
  setMethod("GET");
  setExpectedStatuses("");
  setHeaders("");
  setBody("");
  setError("");
  setEmailNotificationsEnabled(false);
}
useEffect(() => {
  return () => {
    setName("");
    setUrl("");
    setMethod("GET");
    setExpectedStatuses("");
    setHeaders("");
    setBody("");
    setError("");
  };
}, []);
  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (submissionLock.current) return;

    submissionLock.current = true;
    setIsSubmitting(true);
    setError("");



    try {
      const destination = new URL(url.trim());

      if (
        destination.protocol !== "https:" ||
        destination.username ||
        destination.password
      ) {
        throw new Error(
          "Enter a valid HTTPS URL without embedded credentials."
        );
      }

      const payload: Record<string, unknown> = {
        name: name.trim(),
        url: url.trim(),
        method,
        emailNotificationsEnabled,
      };

      if (expectedStatuses.trim()) {
        const statuses = expectedStatuses
          .split(",")
          .map((value) => Number(value.trim()));

        if (
          statuses.some(
            (status) =>
              !Number.isInteger(status) ||
              status < 100 ||
              status > 599
          )
        ) {
          throw new Error(
            "Enter valid HTTP statuses separated by commas."
          );
        }

        payload.expectedStatuses = [...new Set(statuses)];
      }

      if (headers.trim()) {
        let parsedHeaders: unknown;

        try {
          parsedHeaders = JSON.parse(headers);
        } catch {
          throw new Error(
            "Custom headers must contain valid JSON."
          );
        }

        if (
          !parsedHeaders ||
          typeof parsedHeaders !== "object" ||
          Array.isArray(parsedHeaders) ||
          Object.values(parsedHeaders).some(
            (value) => typeof value !== "string"
          )
        ) {
          throw new Error(
            "Headers must be a JSON object with string values."
          );
        }

        payload.headers = parsedHeaders;
      }

      if (allowsBody && body.trim()) {
        try {
          payload.body = JSON.parse(body);
        } catch {
          throw new Error(
            "Request body must contain valid JSON."
          );
        }
      }

      const response = await fetch("/api/monitors", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const result = await response.json().catch(() => null);

if (!response.ok) {
  throw new Error(
    result?.error?.message ??
      "Unable to create monitor. Please try again."
  );
}

resetForm();

router.replace("/monitors");
router.refresh();
      
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "An unexpected error occurred."
      );
    }finally {
  submissionLock.current = false;
  setIsSubmitting(false);
}
  }

  return (
    <form
      onSubmit={handleSubmit}
      autoComplete="off"
      aria-busy={isSubmitting}
      className="max-w-3xl space-y-5"
    >
      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-tp-unhealthy/20 bg-tp-unhealthy/10 p-4 text-sm text-tp-unhealthy"
        >
          <AlertCircle size={18} className="shrink-0" />
          <p>{error}</p>
        </div>
      )}

      <fieldset
        disabled={isSubmitting}
        className="space-y-5 disabled:opacity-70"
      >
        <section className="space-y-4 rounded-xl border border-tp-border bg-tp-surface p-4 sm:p-5">
          <div>
            <h2 className="font-semibold text-tp-text">
              Basic configuration
            </h2>

            <p className="mt-1 text-sm text-tp-muted">
              Define the API endpoint you want to monitor.
            </p>
          </div>

          <div>
            <label htmlFor="name" className={labelClass}>
              Monitor name
            </label>

            <input
              id="name"
              type="text"
              autoComplete="off"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Production API"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="url" className={labelClass}>
              Endpoint URL
            </label>

            <input
              id="url"
              type="url"
              autoComplete="off"
              required
              maxLength={2048}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://api.example.com/health"
              className={inputClass}
            />

            <p className="mt-2 text-xs text-tp-muted">
              Only public HTTPS endpoints are supported.
              Avoid placing credentials in the URL.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="method" className={labelClass}>
                HTTP method
              </label>

              <select
                id="method"
                value={method}
                onChange={(e) =>
                  setMethod(e.target.value as HttpMethod)
                }
                className={inputClass}
              >
                {HTTP_METHODS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <p className={labelClass}>
                Check interval
              </p>

              <div className="rounded-lg border border-tp-border bg-tp-canvas px-4 py-3 text-sm text-tp-muted">
                Every 5 minutes
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="expectedStatuses"
              className={labelClass}
            >
              Expected HTTP statuses
            </label>

         <input
  id="expectedStatuses"
  type="text"
  autoComplete="off"
  value={expectedStatuses}
  onChange={(e) =>
    setExpectedStatuses(e.target.value)
  }
  placeholder="200, 201, 204"
  className={inputClass}
/>

            <p className="mt-2 text-xs text-tp-muted">
              Leave empty to accept all 2xx responses.
              Separate custom statuses with commas.
            </p>
          </div>
        </section>

        <details className="group rounded-xl border border-tp-border bg-tp-surface">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 sm:p-5">
            <div>
              <h2 className="font-semibold text-tp-text">
                Advanced configuration
              </h2>

              <p className="mt-1 text-sm text-tp-muted">
                Custom headers and JSON request body
              </p>
            </div>

            <ChevronDown
              size={20}
              className="shrink-0 text-tp-muted transition-transform group-open:rotate-180"
            />
          </summary>

          <div className="space-y-4 border-t border-tp-border p-4 sm:p-5">
            <div className="flex items-start gap-3 rounded-lg bg-tp-accent/5 p-3 text-xs text-tp-accent">
              <LockKeyhole size={16} className="shrink-0" />

              <p>
                Custom headers and request bodies are
                encrypted before being stored.
              </p>
            </div>

            <div>
              <label
                htmlFor="headers"
                className={labelClass}
              >
                Custom headers (JSON)
              </label>

              <textarea
                id="headers"
                rows={5}
                spellCheck={false}
                autoComplete="off"
                value={headers}
                onChange={(e) => setHeaders(e.target.value)}
                placeholder={'{\n  "Authorization": "Bearer your-token"\n}'}
                className={`${inputClass} resize-y font-mono`}
              />
            </div>

            {allowsBody && (
              <div>
                <label
                  htmlFor="body"
                  className={labelClass}
                >
                  Request body (JSON)
                </label>

                <textarea
                  id="body"
                  rows={5}
                  spellCheck={false}
                  autoComplete="off"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={'{\n  "name": "Test User"\n}'}
                  className={`${inputClass} resize-y font-mono`}
                />
              </div>
            )}

            {!allowsBody && (
              <p className="text-xs text-tp-muted">
                Request bodies are available for POST,
                PUT and PATCH requests.
              </p>
            )}
          </div>
        </details>
<section className="rounded-xl border border-tp-border bg-tp-surface p-4 sm:p-5">
  <h2 className="font-semibold text-tp-text">
    Email notifications
  </h2>

  <label className="mt-4 flex items-start gap-3">
    <input
      type="checkbox"
      checked={emailNotificationsEnabled}
      onChange={(event) =>
        setEmailNotificationsEnabled(
          event.target.checked
        )
      }
      className="mt-1 accent-tp-accent"
    />

    <div>
      <span className="text-sm font-medium text-tp-text">
        Enable email notifications
      </span>

      <p className="mt-1 text-sm text-tp-muted">
        Receive incident and recovery alerts
        through your account email address.
      </p>
    </div>
  </label>
</section>
        {!["GET", "HEAD"].includes(method) && (
          <div className="rounded-lg border border-tp-accent/20 bg-tp-accent/5 p-4 text-sm text-tp-accent">
            This HTTP method may modify data on the target
            server. Only monitor endpoints you are authorized
            to call repeatedly.
          </div>
        )}
      </fieldset>

      <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3">
<Link
  href="/monitors"
  onClick={resetForm}
  className="rounded-lg border border-tp-border px-5 py-3 text-sm text-tp-muted transition-colors hover:bg-tp-elevated/50"
>
  Cancel
</Link>

        <button
          type="submit"
          disabled={isSubmitting}
          className="flex items-center justify-center gap-2 rounded-lg bg-tp-accent px-5 py-3 text-sm font-semibold text-tp-canvas transition-colors hover:bg-tp-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting && (
            <Loader2 size={17} className="animate-spin" />
          )}

          {isSubmitting
            ? "Creating monitor..."
            : "Create Monitor"}
        </button>
      </div>
    </form>
  );
}