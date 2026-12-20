"use client";

import {
  useState,
  useRef,
  type FormEvent,
} from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  AlertCircle,
  Loader2,
  LockKeyhole,
  Bell,
} from "lucide-react";

import type {
  getMonitorForEdit,
} from "@/lib/services/monitor-edit.service";

type Monitor = NonNullable<
  Awaited<ReturnType<typeof getMonitorForEdit>>
>;

type SecretAction = "keep" | "replace" | "clear";

const HTTP_METHODS = [
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
] as const;

const BODY_ALLOWED_METHODS = [
  "POST",
  "PUT",
  "PATCH",
];

const inputClass =
  "w-full rounded-lg border border-tp-border bg-tp-canvas px-4 py-3 text-sm text-tp-text outline-none focus:border-tp-accent/60";

const labelClass =
  "mb-2 block text-sm font-medium text-tp-muted";

const sectionClass =
  "space-y-4 rounded-xl border border-tp-border bg-tp-surface p-4 sm:p-5";

function parseStatuses(value: string) {
  if (!value.trim()) {
    return Array.from(
      { length: 100 },
      (_, index) => 200 + index
    );
  }

  const statuses = value
    .split(",")
    .map((item) => Number(item.trim()));

  if (
    statuses.some(
      (item) =>
        !Number.isInteger(item) ||
        item < 100 ||
        item > 599
    )
  ) {
    throw new Error(
      "Enter valid HTTP statuses separated by commas."
    );
  }

  return [...new Set(statuses)];
}

function parseJson(
  value: FormDataEntryValue | null,
  label: string
): unknown {
  try {
    return JSON.parse(String(value ?? ""));
  } catch {
    throw new Error(
      `${label} must contain valid JSON.`
    );
  }
}

export default function EditMonitorForm({
  monitor,
}: {
  monitor: Monitor;
}) {
  const router = useRouter();

  const [method, setMethod] = useState(
    monitor.method
  );

  const [replaceUrl, setReplaceUrl] =
    useState(false);

  const [headersAction, setHeadersAction] =
    useState<SecretAction>("keep");

  const [bodyAction, setBodyAction] =
    useState<SecretAction>("keep");

  const [isSubmitting, setIsSubmitting] =
    useState(false);

  const [error, setError] = useState("");

  const submissionLock = useRef(false);

  const allowsBody =
    BODY_ALLOWED_METHODS.includes(method);

  const monitorPath =
    `/monitors/${monitor.id}`;

  const isDefaultStatuses =
    monitor.expectedStatuses.length === 100 &&
    [...monitor.expectedStatuses]
      .sort((a, b) => a - b)
      .every(
        (status, index) =>
          status === index + 200
      );

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (submissionLock.current) {
      return;
    }

    const form = new FormData(
      event.currentTarget
    );

    submissionLock.current = true;
    setIsSubmitting(true);
    setError("");

    try {
      const headersUpdate =
        headersAction === "replace"
          ? {
              action: "replace",
              value: parseJson(
                form.get("headers"),
                "Custom headers"
              ),
            }
          : {
              action: headersAction,
            };

      const bodyUpdate = !allowsBody
        ? { action: "clear" }
        : bodyAction === "replace"
          ? {
              action: "replace",
              value: parseJson(
                form.get("body"),
                "Request body"
              ),
            }
          : {
              action: bodyAction,
            };

      const payload = {
        settingsVersion:
          monitor.settingsVersion,

        name: String(
          form.get("name") ?? ""
        ).trim(),

        method,

        expectedStatuses: parseStatuses(
          String(
            form.get("expectedStatuses") ?? ""
          )
        ),

        emailNotificationsEnabled:
          form.get("emailNotifications") ===
          "on",

        headersUpdate,

        bodyUpdate,

        ...(replaceUrl
          ? {
              url: String(
                form.get("url") ?? ""
              ).trim(),
            }
          : {}),
      };

      const response = await fetch(
        `/api/monitors/${encodeURIComponent(monitor.id)}`,
        {
          method: "PATCH",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify(payload),
        }
      );

      const result = await response
        .json()
        .catch(() => null);

      if (!response.ok) {
        throw new Error(
          result?.error?.message ??
            "Unable to update monitor."
        );
      }

      router.replace(monitorPath);
      router.refresh();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "An unexpected error occurred."
      );
    } finally {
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
          className="flex items-start gap-3 rounded-lg bg-tp-unhealthy/10 p-4 text-sm text-tp-unhealthy"
        >
          <AlertCircle
            size={18}
            className="shrink-0"
          />

          {error}
        </div>
      )}

      <fieldset
        disabled={isSubmitting}
        className="space-y-5 disabled:opacity-70"
      >
        <section className={sectionClass}>
          <h2 className="font-semibold text-tp-text">
            Basic configuration
          </h2>

          <div>
            <label
              htmlFor="name"
              className={labelClass}
            >
              Monitor name
            </label>

            <input
              id="name"
              name="name"
              defaultValue={monitor.name}
              required
              maxLength={100}
              className={inputClass}
            />
          </div>

          <div>
            <p className={labelClass}>
              Current endpoint
            </p>

            <p className="break-all rounded-lg border border-tp-border bg-tp-canvas p-3 text-sm text-tp-muted">
              {monitor.endpointDisplay}
            </p>

            <p className="mt-2 text-xs text-tp-muted">
              Stored URL query parameters are hidden.
            </p>

            <label className="mt-4 flex items-center gap-3 text-sm text-tp-muted">
              <input
                type="checkbox"
                checked={replaceUrl}
                onChange={(event) =>
                  setReplaceUrl(
                    event.target.checked
                  )
                }
                className="accent-tp-accent"
              />

              Change endpoint URL
            </label>

            {replaceUrl && (
              <div className="mt-3">
                <label
                  htmlFor="new-url"
                  className={labelClass}
                >
                  New endpoint URL
                </label>

                <input
                  id="new-url"
                  name="url"
                  type="url"
                  required
                  maxLength={2048}
                  placeholder="https://api.example.com/health"
                  className={inputClass}
                />

                <p className="mt-2 text-xs text-tp-accent">
                  Enter the complete new URL.
                  Replace or remove existing secrets
                  when changing the endpoint.
                </p>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="method"
              className={labelClass}
            >
              HTTP method
            </label>

            <select
              id="method"
              value={method}
              onChange={(event) =>
                setMethod(
                  event.target.value as
                    Monitor["method"]
                )
              }
              className={inputClass}
            >
              {HTTP_METHODS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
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
              name="expectedStatuses"
              defaultValue={
                isDefaultStatuses
                  ? ""
                  : monitor.expectedStatuses.join(
                      ", "
                    )
              }
              placeholder="200, 201, 204"
              className={inputClass}
            />

            <p className="mt-2 text-xs text-tp-muted">
              Leave empty to accept all 2xx responses.
            </p>
          </div>
        </section>

        <section className={sectionClass}>
          <h2 className="flex items-center gap-2 font-semibold text-tp-text">
            <LockKeyhole
              size={18}
              className="text-tp-accent"
            />

            Encrypted configuration
          </h2>

          <div>
            <label
              htmlFor="headers-action"
              className={labelClass}
            >
              Custom headers
            </label>

            <p className="mb-3 text-xs text-tp-muted">
              {monitor.hasHeaders
                ? "Encrypted headers are stored."
                : "No custom headers are stored."}
            </p>

            <select
              id="headers-action"
              value={headersAction}
              onChange={(event) =>
                setHeadersAction(
                  event.target.value as
                    SecretAction
                )
              }
              className={inputClass}
            >
              <option value="keep">
                Keep existing headers
              </option>

              <option value="replace">
                Replace headers
              </option>

              <option value="clear">
                Remove headers
              </option>
            </select>

            {headersAction === "replace" && (
              <textarea
                name="headers"
                aria-label="New custom headers"
                required
                rows={5}
                spellCheck={false}
                placeholder={'{"Authorization":"Bearer token"}'}
                className={`${inputClass} mt-3 font-mono`}
              />
            )}
          </div>

          <div>
            <label
              htmlFor="body-action"
              className={labelClass}
            >
              Request body
            </label>

            {allowsBody ? (
              <>
                <select
                  id="body-action"
                  value={bodyAction}
                  onChange={(event) =>
                    setBodyAction(
                      event.target.value as
                        SecretAction
                    )
                  }
                  className={inputClass}
                >
                  <option value="keep">
                    Keep existing body
                  </option>

                  <option value="replace">
                    Replace body
                  </option>

                  <option value="clear">
                    Remove body
                  </option>
                </select>

                {bodyAction === "replace" && (
                  <textarea
                    name="body"
                    aria-label="New request body"
                    required
                    rows={5}
                    spellCheck={false}
                    placeholder='{"message":"test"}'
                    className={`${inputClass} mt-3 font-mono`}
                  />
                )}
              </>
            ) : (
              <p className="text-sm text-tp-muted">
                {monitor.hasBody
                  ? "The stored request body will be removed when you save this HTTP method."
                  : "This HTTP method does not support a request body."}
              </p>
            )}
          </div>
        </section>

        <section className={sectionClass}>
          <h2 className="flex items-center gap-2 font-semibold text-tp-text">
            <Bell
              size={18}
              className="text-tp-accent"
            />

            Email notifications
          </h2>

          <label className="flex items-start gap-3">
            <input
              name="emailNotifications"
              type="checkbox"
              defaultChecked={
                monitor.emailNotificationsEnabled
              }
              className="mt-1 accent-tp-accent"
            />

            <div>
              <p className="text-sm font-medium text-tp-text">
                Enable email notifications
              </p>

              <p className="mt-1 text-sm text-tp-muted">
                Receive an email when an incident opens
                or a recovery is detected.
              </p>
            </div>
          </label>
        </section>

        {!["GET", "HEAD"].includes(method) && (
          <p className="rounded-lg bg-tp-accent/10 p-4 text-sm text-tp-accent">
            This HTTP method may modify data.
            Only monitor endpoints you are authorized
            to call repeatedly.
          </p>
        )}
      </fieldset>

      <div className="flex flex-wrap justify-end gap-2 sm:gap-3">
        <Link
          href={monitorPath}
          className="rounded-lg border border-tp-border px-5 py-3 text-sm text-tp-muted"
        >
          Cancel
        </Link>

        <button
          type="submit"
          disabled={isSubmitting}
          className="flex items-center gap-2 rounded-lg bg-tp-accent px-5 py-3 text-sm font-semibold text-tp-canvas disabled:opacity-60"
        >
          {isSubmitting && (
            <Loader2
              size={17}
              className="motion-safe:animate-spin"
            />
          )}

          {isSubmitting
            ? "Saving changes..."
            : "Save changes"}
        </button>
      </div>
    </form>
  );
}