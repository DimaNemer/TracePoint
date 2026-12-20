"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  LayoutDashboard,
  Settings,
  X,
} from "lucide-react";

const navigation = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { name: "Monitors", href: "/monitors", icon: Activity },
  { name: "Incidents", href: "/incidents", icon: AlertTriangle },
  { name: "Settings", href: "/settings", icon: Settings },
];

type SidebarProps = {
  isOpen: boolean;
  onClose: () => void;
};

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const pathname = usePathname();

  return (
    <>
      {isOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
        />
      )}

      <aside
        id="dashboard-sidebar"
        className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-tp-border bg-tp-surface transition-transform duration-200 lg:translate-x-0 ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-tp-border px-5">
          <Link
            href="/dashboard"
            onClick={onClose}
            className="flex items-center gap-2.5"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-tp-accent font-bold text-tp-canvas">
              T
            </div>
            <span className="text-xl font-semibold">TracePoint</span>
          </Link>

          <button
            type="button"
            aria-label="Close sidebar"
            onClick={onClose}
            className="cursor-pointer text-tp-muted hover:text-tp-text lg:hidden"
          >
            <X size={22} />
          </button>
        </div>

        <nav aria-label="Main navigation" className="flex-1 space-y-1.5 p-3">
          <p className="px-3 pb-2 pt-3 text-xs font-semibold tracking-wider text-tp-subtle">
            WORKSPACE
          </p>

          {navigation.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href ||
              pathname.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? "bg-tp-accent/10 text-tp-accent"
                    : "text-tp-muted hover:bg-tp-elevated/50 hover:text-tp-text"
                }`}
              >
                <Icon size={19} className="shrink-0" />
                {item.name}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-tp-border p-4">
          <p className="text-xs text-tp-subtle">
            TracePoint · API Monitoring
          </p>
        </div>
      </aside>
    </>
  );
}