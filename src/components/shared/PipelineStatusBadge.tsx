import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDot,
  Clock,
  Download,
  FileEdit,
  Globe,
  MinusCircle,
  Upload,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { BpsUploadStatus, IgFetchStatus } from "@/generated/prisma/enums";

export type PipelineStatus = IgFetchStatus | BpsUploadStatus;

interface StatusConfig {
  label: string;
  icon: LucideIcon;
  toneClass: string;
}

const STATUS_CONFIG: Record<PipelineStatus, StatusConfig> = {
  // Stage 1: Instagram Fetch & .jpg Conversion
  DISCOVERED: {
    label: "Terdeteksi",
    icon: CircleDot,
    toneClass: "bg-muted text-text-secondary border-border",
  },
  DOWNLOADING: {
    label: "Mengunduh",
    icon: Download,
    toneClass: "bg-status-info-bg text-status-info border-status-info-border",
  },
  DOWNLOADED: {
    label: "Terunduh",
    icon: CheckCircle2,
    toneClass:
      "bg-status-success-bg text-status-success border-status-success-border",
  },
  FAILED_DOWNLOAD: {
    label: "Gagal unduh",
    icon: XCircle,
    toneClass:
      "bg-status-danger-bg text-status-danger border-status-danger-border",
  },

  // Stage 2: Curation & Web BPS Upload
  READY_FOR_REVIEW: {
    label: "Siap ditinjau",
    icon: FileEdit,
    toneClass:
      "bg-status-warning-bg text-status-warning border-status-warning-border",
  },
  QUEUED_FOR_UPLOAD: {
    label: "Dalam antrean",
    icon: Clock,
    toneClass:
      "bg-status-warning-bg text-status-warning border-status-warning-border",
  },
  UPLOADING: {
    label: "Mengunggah",
    icon: Upload,
    toneClass: "bg-status-info-bg text-status-info border-status-info-border",
  },
  PUBLISHED: {
    label: "Tayang",
    icon: Globe,
    toneClass:
      "bg-status-success-bg text-status-success border-status-success-border",
  },
  FAILED_UPLOAD: {
    label: "Gagal unggah",
    icon: XCircle,
    toneClass:
      "bg-status-danger-bg text-status-danger border-status-danger-border",
  },
  NEEDS_MANUAL_ACTION: {
    label: "Butuh tindakan",
    icon: AlertTriangle,
    toneClass:
      "bg-status-danger-bg text-status-danger border-status-danger-border",
  },
  SKIPPED: {
    label: "Dilewati",
    icon: MinusCircle,
    toneClass: "bg-muted text-muted-foreground border-border",
  },
};

export interface PipelineStatusBadgeProps {
  status: PipelineStatus;
  className?: string;
}

/**
 * Displays a calm, institutional status badge for Stage 1 and Stage 2 pipeline states.
 */
export function PipelineStatusBadge({
  status,
  className,
}: PipelineStatusBadgeProps) {
  const config = STATUS_CONFIG[status];
  const Icon = config.icon;

  return (
    <span
      data-slot="pipeline-status-badge"
      data-status={status}
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs leading-none font-medium whitespace-nowrap transition-colors duration-150",
        config.toneClass,
        className
      )}
    >
      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
      <span>{config.label}</span>
    </span>
  );
}
