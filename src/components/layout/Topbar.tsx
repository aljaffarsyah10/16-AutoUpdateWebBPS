"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Menu } from "lucide-react";
import { cn } from "@/lib/utils";

export type PipelineHealthStatus = "ready" | "running" | "error";

const PIPELINE_STATUS_MAP: Record<
  PipelineHealthStatus,
  { label: string; dotClass: string }
> = {
  ready: {
    label: "Pipeline siap",
    dotClass: "bg-status-success",
  },
  running: {
    label: "Pipeline berjalan",
    dotClass: "bg-status-info",
  },
  error: {
    label: "Perlu perhatian",
    dotClass: "bg-status-danger",
  },
};

export interface TopbarProps {
  title: string;
  pipelineStatus?: PipelineHealthStatus;
  onMenuOpen: () => void;
}

/**
 * Institutional application header with page title, live pipeline status indicator, and logout link.
 */
export function Topbar({
  title,
  pipelineStatus = "ready",
  onMenuOpen,
}: TopbarProps) {
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const statusInfo = PIPELINE_STATUS_MAP[pipelineStatus];

  async function handleLogout() {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
      setIsLoggingOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4 md:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onMenuOpen}
          aria-label="Buka menu navigasi"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-text-secondary transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
        >
          <Menu className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        </button>

        <h1 className="truncate text-base font-medium text-foreground md:text-lg">
          {title}
        </h1>
      </div>

      <div className="flex shrink-0 items-center gap-4">
        <div
          className="hidden items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-text-secondary sm:inline-flex"
          aria-live="polite"
        >
          <span
            className={cn("h-2 w-2 shrink-0 rounded-full", statusInfo.dotClass)}
            aria-hidden="true"
          />
          <span>{statusInfo.label}</span>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-muted-foreground md:inline">
            Operator BPS
          </span>
          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={isLoggingOut}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>{isLoggingOut ? "Keluar..." : "Keluar"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
