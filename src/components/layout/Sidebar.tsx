"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  DatabaseZap,
  Images,
  LayoutDashboard,
  Newspaper,
  ScrollText,
  Settings,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  {
    label: "Dashboard",
    href: "/dashboard",
    icon: LayoutDashboard,
  },
  {
    label: "Konten Instagram",
    href: "/instagram",
    icon: Images,
  },
  {
    label: "Antrean Web BPS",
    href: "/upload-queue",
    icon: Upload,
  },
  {
    label: "Berita Web BPS",
    href: "/bps-berita",
    icon: Newspaper,
  },
  {
    label: "Log Aktivitas",
    href: "/logs",
    icon: ScrollText,
  },
  {
    label: "Pengaturan",
    href: "/settings",
    icon: Settings,
  },
];

interface SidebarContentProps {
  onNavigate?: () => void;
  showCloseButton?: boolean;
  onClose?: () => void;
}

function SidebarContent({
  onNavigate,
  showCloseButton = false,
  onClose,
}: SidebarContentProps) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-5">
        <Link
          href="/dashboard"
          onClick={onNavigate}
          className="flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <DatabaseZap className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span className="flex flex-col">
            <span className="text-sm font-medium leading-tight text-foreground">
              BPS Sitaro
            </span>
            <span className="text-xs leading-tight text-muted-foreground">
              Sinkronisasi konten
            </span>
          </span>
        </Link>

        {showCloseButton ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup menu navigasi"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors duration-150 hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <nav aria-label="Navigasi utama" className="flex-1 space-y-1 p-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            pathname === item.href || pathname.startsWith(`${item.href}/`);

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isActive
                  ? "bg-sidebar-accent font-medium text-primary"
                  : "font-normal text-text-secondary hover:bg-sidebar-accent/70 hover:text-foreground"
              )}
            >
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0",
                  isActive ? "text-primary" : "text-text-secondary"
                )}
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-sidebar-border px-5 py-4">
        <p className="text-xs font-medium text-foreground">Akun @bps_sitaro</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          BPS Kab. Kep. Sitaro
        </p>
      </div>
    </div>
  );
}

export interface SidebarProps {
  mobileOpen: boolean;
  onMobileClose: () => void;
}

/**
 * Fixed desktop sidebar (252px) and mobile slide-over navigation drawer.
 */
export function Sidebar({ mobileOpen, onMobileClose }: SidebarProps) {
  return (
    <>
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[252px] lg:flex-col lg:border-r lg:border-sidebar-border">
        <SidebarContent />
      </aside>

      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi"
        >
          <div
            className="fixed inset-0 bg-foreground/25 transition-opacity duration-150"
            onClick={onMobileClose}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-[252px] border-r border-sidebar-border bg-sidebar">
            <SidebarContent
              onNavigate={onMobileClose}
              showCloseButton
              onClose={onMobileClose}
            />
          </aside>
        </div>
      ) : null}
    </>
  );
}
