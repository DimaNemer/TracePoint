"use client";

import { useState } from "react";
import Sidebar from "./sidebar";
import Header from "./header";

type DashboardShellProps = {
  children: React.ReactNode;
  userName: string;
};

export default function DashboardShell({
  children,
  userName,
}: DashboardShellProps) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  return (
    <div className="min-h-screen bg-tp-canvas text-tp-text">
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      <div className="min-h-screen min-w-0 lg:pl-60">
        <Header
          userName={userName}
          onMenuClick={() => setIsSidebarOpen(true)}
        />

        <main className="mx-auto w-full min-w-0 max-w-7xl px-4 py-6 sm:px-6 sm:py-7">
          {children}
        </main>
      </div>
    </div>
  );
}