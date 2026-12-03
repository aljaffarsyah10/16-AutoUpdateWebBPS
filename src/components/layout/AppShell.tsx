"use client";

import { useEffect, useState } from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import {
  Topbar,
  type PipelineHealthStatus,
} from "@/components/layout/Topbar";

export interface AppShellProps {
  title: string;
  pipelineStatus?: PipelineHealthStatus;
  children: React.ReactNode;
}

/**
 * Main application shell with fixed desktop sidebar, mobile drawer, topbar, and fluid 1440px content container.
 */
export function AppShell({
  title,
  pipelineStatus = "ready",
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Sidebar
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />

      <div className="flex min-h-screen flex-col lg:pl-[252px]">
        <Topbar
          title={title}
          pipelineStatus={pipelineStatus}
          onMenuOpen={() => setMobileOpen(true)}
        />

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-6 md:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
