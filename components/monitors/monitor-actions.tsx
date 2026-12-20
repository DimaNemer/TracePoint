"use client";

import { useRef, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  MoreVertical,
  Trash2,
  Loader2,
  AlertCircle,
  Pause,
  Play,
  Pencil,
} from "lucide-react";

type MonitorActionsProps = {
  monitorId: string;
  monitorName: string;
  monitorStatus: "ACTIVE" | "PAUSED" | "DELETING";
  redirectAfterDelete?: "/monitors";
};

export default function MonitorActions({
  monitorId,
  monitorName,
  monitorStatus,
  redirectAfterDelete,
}: MonitorActionsProps) {
  const router = useRouter();

  // UI states
  const [isOpen, setIsOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isChangingStatus, setIsChangingStatus] =
    useState(false);

  // Error states
  const [error, setError] = useState("");
  const [statusError, setStatusError] = useState("");

  // References
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Request locks
  const deletionLock = useRef(false);
  const statusLock = useRef(false);

  const isPaused = monitorStatus === "PAUSED";
  const isBusy = isDeleting || isChangingStatus;

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!isOpen) return;

    function handleOutsideClick(event: PointerEvent) {
      if (
        !menuRef.current?.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener(
      "pointerdown",
      handleOutsideClick
    );

    document.addEventListener(
      "keydown",
      handleKeyDown
    );

    return () => {
      document.removeEventListener(
        "pointerdown",
        handleOutsideClick
      );

      document.removeEventListener(
        "keydown",
        handleKeyDown
      );
    };
  }, [isOpen]);

  // Pause or resume monitor
  async function handleStatusChange() {
    if (
      statusLock.current ||
      deletionLock.current ||
      monitorStatus === "DELETING"
    ) {
      return;
    }

    statusLock.current = true;
    setIsChangingStatus(true);
    setStatusError("");
    setIsOpen(false);

    const action = isPaused ? "resume" : "pause";

    try {
      const response = await fetch(
        `/api/monitors/${encodeURIComponent(monitorId)}/${action}`,
        {
          method: "POST",
        }
      );

      const result = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          result?.error?.message ??
            `Unable to ${action} monitor.`
        );
      }

      router.refresh();
    } catch (error) {
      setStatusError(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again."
      );
    } finally {
      statusLock.current = false;
      setIsChangingStatus(false);
    }
  }

  // Open deletion confirmation
  function openDeleteDialog() {
    if (
      deletionLock.current ||
      statusLock.current ||
      monitorStatus === "DELETING"
    ) {
      return;
    }

    setIsOpen(false);
    setError("");
    setStatusError("");

    dialogRef.current?.showModal();
  }

  // Close deletion confirmation
  function closeDeleteDialog() {
    if (deletionLock.current) return;

    dialogRef.current?.close();
    setError("");
    triggerRef.current?.focus();
  }

  // Delete monitor
  async function handleDelete() {
    if (
      deletionLock.current ||
      statusLock.current ||
      monitorStatus === "DELETING"
    ) {
      return;
    }

    deletionLock.current = true;
    setIsDeleting(true);
    setError("");

    let succeeded = false;

    try {
      const response = await fetch(
        `/api/monitors/${encodeURIComponent(monitorId)}`,
        {
          method: "DELETE",
        }
      );

      const result = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          result?.error?.message ??
            "Unable to delete monitor."
        );
      }
succeeded = true;

dialogRef.current?.close();

if (redirectAfterDelete) {
  router.replace(redirectAfterDelete);
}

router.refresh();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again."
      );
    } finally {
      if (!succeeded) {
        deletionLock.current = false;
        setIsDeleting(false);
      }
    }
  }

  return (
    <div ref={menuRef} className="relative flex shrink-0 items-center gap-1">
      {/* Actions trigger */}
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Actions for ${monitorName}`}
        aria-expanded={isOpen}
        disabled={isBusy || monitorStatus === "DELETING"}
        onClick={() => {
          setStatusError("");
          setIsOpen((previous) => !previous);
        }}
        className="rounded-lg p-2 text-tp-muted transition-colors hover:bg-tp-elevated/50 hover:text-tp-text disabled:opacity-50"
      >
        {isBusy ? (
          <Loader2
            size={18}
            className="motion-safe:animate-spin"
          />
        ) : (
          <MoreVertical size={18} />
        )}
      </button>

      {/* Actions dropdown */}
      {isOpen && (
        <div className="absolute right-0 top-full z-30 mt-2 w-48 rounded-lg border border-tp-border bg-tp-elevated p-1.5 shadow-xl">
          {monitorStatus !== "DELETING" && (
            <button
              type="button"
              disabled={isBusy}
              onClick={handleStatusChange}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-left text-sm text-tp-muted transition-colors hover:bg-tp-elevated/50 hover:text-tp-text disabled:opacity-50"
            >
              {isPaused ? (
                <Play
                  size={16}
                  className="text-tp-healthy"
                />
              ) : (
                <Pause
                  size={16}
                  className="text-tp-accent"
                />
              )}

              {isPaused
                ? "Resume monitor"
                : "Pause monitor"}
            </button>
          )}

          <div className="my-1 border-t border-tp-border" />

          <button
            type="button"
            disabled={
              isBusy || monitorStatus === "DELETING"
            }
            onClick={openDeleteDialog}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-left text-sm text-tp-unhealthy transition-colors hover:bg-tp-unhealthy/10 disabled:opacity-50"
          >
            <Trash2 size={16} />
            Delete monitor
          </button>
        </div>
      )}

      {/* Pause and resume errors */}
      {statusError && (
        <div
          role="alert"
          className="absolute right-0 top-full z-40 mt-2 w-56 rounded-lg border border-tp-unhealthy/20 bg-tp-elevated p-3 text-xs text-tp-unhealthy shadow-xl"
        >
          <div className="flex items-start gap-2">
            <AlertCircle
              size={16}
              className="shrink-0"
            />

            <p className="flex-1">{statusError}</p>

            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setStatusError("")}
              className="text-tp-muted hover:text-tp-text"
            >
              ×
            </button>
          </div>
        </div>
      )}
      {monitorStatus !== "DELETING" && !isBusy && (
  <Link
    href={`/monitors/${monitorId}/edit`}
    prefetch={false}
    onClick={() => setIsOpen(false)}
    className="inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm text-tp-muted transition-colors hover:bg-tp-elevated/50 hover:text-tp-text"
  >
    <Pencil
      size={16}
      className="text-tp-accent"
    />

    Edit monitor
  </Link>
)}

      {/* Delete confirmation dialog */}
      <dialog
        ref={dialogRef}
        aria-labelledby={`delete-title-${monitorId}`}
        aria-describedby={`delete-description-${monitorId}`}
        onCancel={(event) => {
          event.preventDefault();
          closeDeleteDialog();
        }}
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-tp-border bg-tp-surface p-6 text-tp-text shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
      >
        <div className="inline-flex rounded-xl bg-tp-unhealthy/10 p-3 text-tp-unhealthy">
          <Trash2 size={24} />
        </div>

        <h2
          id={`delete-title-${monitorId}`}
          className="mt-4 text-xl font-semibold"
        >
          Delete monitor?
        </h2>

        <p
          id={`delete-description-${monitorId}`}
          className="mt-3 break-words text-sm leading-relaxed text-tp-muted"
        >
          Are you sure you want to delete{" "}
          <span className="font-medium text-tp-text">
            {monitorName}
          </span>
          ? This action cannot be undone.
        </p>

        {/* Deletion errors */}
        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg bg-tp-unhealthy/10 p-3 text-sm text-tp-unhealthy"
          >
            <AlertCircle
              size={17}
              className="shrink-0"
            />

            <p>{error}</p>
          </div>
        )}

        {/* Dialog buttons */}
        <div
          aria-busy={isDeleting}
          className="mt-6 flex flex-wrap justify-end gap-3"
        >
          <button
            type="button"
            autoFocus
            disabled={isDeleting}
            onClick={closeDeleteDialog}
            className="rounded-lg border border-tp-border px-4 py-2.5 text-sm text-tp-muted transition-colors hover:bg-tp-elevated/50 disabled:opacity-50"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={isBusy || monitorStatus === "DELETING"}
            onClick={handleDelete}
            className="flex items-center gap-2 rounded-lg bg-tp-unhealthy px-4 py-2.5 text-sm font-medium text-tp-canvas transition-colors hover:bg-tp-unhealthy disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isDeleting && (
              <Loader2
                size={16}
                className="motion-safe:animate-spin"
              />
            )}

            {isDeleting
              ? "Deleting..."
              : "Delete monitor"}
          </button>
        </div>
      </dialog>
    </div>
  );
}