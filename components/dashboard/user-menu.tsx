"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  UserRound,
  ChevronDown,
  Settings,
  Link2,
  LogOut,
} from "lucide-react";
import { logoutAction } from "@/actions/auth";

type UserMenuProps = {
  userName: string;
};

export default function UserMenu({ userName }: UserMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        menuRef.current &&
        !menuRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && isOpen) {
        setIsOpen(false);
        buttonRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isOpen]);

  return (
    <div ref={menuRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Account options"
        aria-expanded={isOpen}
        aria-controls="user-dropdown"
        className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg focus-visible:outline-2 focus-visible:outline-tp-accent sm:gap-3"
      >
        <div className="hidden min-w-0 max-w-40 text-right sm:block">
          <p className="truncate text-sm font-medium">{userName}</p>
          <p className="text-xs text-tp-subtle">
            Developer workspace
          </p>
        </div>

        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-tp-accent/20 bg-tp-accent/10 text-tp-accent">
          <UserRound size={20} />
        </div>

        <ChevronDown
          size={16}
          className={`shrink-0 text-tp-muted transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen && (
        <div
          id="user-dropdown"
          className="absolute right-0 top-full z-50 mt-3 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-tp-border bg-tp-surface shadow-2xl"
        >
          <div className="border-b border-tp-border p-4">
            <p className="truncate text-sm font-semibold">
              {userName}
            </p>

            <p className="mt-1 text-xs text-tp-muted">
              Signed in to TracePoint
            </p>
          </div>

          <div className="space-y-1 p-2">
            <Link
              href="/settings"
              onClick={() => setIsOpen(false)}
              className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-tp-muted transition hover:bg-tp-elevated/50 hover:text-tp-text"
            >
              <Settings size={17} />
              Account settings
            </Link>

            <Link
              href="/settings/accounts"
              onClick={() => setIsOpen(false)}
              className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-tp-muted transition hover:bg-tp-elevated/50 hover:text-tp-text"
            >
              <Link2 size={17} />
              Connected accounts
            </Link>
          </div>

          <div className="border-t border-tp-border p-2">
            <form action={logoutAction}>
              <button
                type="submit"
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-3 text-sm text-tp-unhealthy transition hover:bg-tp-unhealthy/10"
              >
                <LogOut size={17} />
                Sign out
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}