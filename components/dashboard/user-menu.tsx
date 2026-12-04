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
        className="flex cursor-pointer items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-cyan-400"
      >
        <div className="hidden text-right sm:block">
          <p className="text-sm font-medium">{userName}</p>
          <p className="text-xs text-slate-500">
            Developer workspace
          </p>
        </div>

        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-cyan-400/20 bg-cyan-400/10 text-cyan-400">
          <UserRound size={20} />
        </div>

        <ChevronDown
          size={16}
          className={`text-slate-400 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen && (
        <div
          id="user-dropdown"
          className="absolute right-0 top-full z-50 mt-3 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-white/10 bg-[#0d1526] shadow-2xl"
        >
          <div className="border-b border-white/10 p-4">
            <p className="truncate text-sm font-semibold">
              {userName}
            </p>

            <p className="mt-1 text-xs text-slate-400">
              Signed in to TracePoint
            </p>
          </div>

          <div className="space-y-1 p-2">
            <Link
              href="/settings"
              onClick={() => setIsOpen(false)}
              className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-slate-300 transition hover:bg-white/5 hover:text-white"
            >
              <Settings size={17} />
              Account settings
            </Link>

            <Link
              href="/settings/accounts"
              onClick={() => setIsOpen(false)}
              className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-slate-300 transition hover:bg-white/5 hover:text-white"
            >
              <Link2 size={17} />
              Connected accounts
            </Link>
          </div>

          <div className="border-t border-white/10 p-2">
            <form action={logoutAction}>
              <button
                type="submit"
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-3 text-sm text-rose-400 transition hover:bg-rose-500/10"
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