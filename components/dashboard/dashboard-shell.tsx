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
    <div className="min-h-screen bg-[#080d19] text-white">
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      <div className="min-h-screen lg:pl-64">
        <Header
          userName={userName}
          onMenuClick={() => setIsSidebarOpen(true)}
        />

        <main className="mx-auto w-full max-w-7xl px-5 py-8 sm:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}