"use client";

import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import UserMenu from "./user-menu";

type HeaderProps = {
  userName: string;
  onMenuClick: () => void;
};

const pageTitles: Record<string, string> = {
  "/dashboard": "Overview",
  "/monitors": "Monitors",
  "/incidents": "Incidents",
  "/settings": "Settings",
};

export default function Header({
  userName,
  onMenuClick,
}: HeaderProps) {
  const pathname = usePathname();

  const title =
    pageTitles[pathname] ??
    pageTitles[`/${pathname.split("/")[1]}`] ??
    "Workspace";

  return (
    <header className="sticky top-0 z-30 flex h-20 items-center justify-between border-b border-white/10 bg-[#080d19]/95 px-5 backdrop-blur-md sm:px-8">
      <div className="flex items-center gap-4">
        <button
          type="button"
          aria-label="Open navigation"
          aria-controls="dashboard-sidebar"
          onClick={onMenuClick}
          className="cursor-pointer rounded-lg p-2 text-slate-300 hover:bg-white/10 lg:hidden"
        >
          <Menu size={22} />
        </button>

        <h2 className="text-lg font-semibold">{title}</h2>
      </div>

      <UserMenu userName={userName} />
    </header>
  );
}