import { cn } from "@/lib/utils";

export interface StatCardProps {
  label: string;
  value: string | number;
  context?: string;
  className?: string;
}

/**
 * Displays a concise metric card with label, tabular figure, and optional context.
 */
export function StatCard({ label, value, context, className }: StatCardProps) {
  return (
    <div
      data-slot="stat-card"
      className={cn(
        "flex flex-col justify-between gap-2 rounded-xl border border-border bg-card p-5 text-card-foreground",
        className
      )}
    >
      <span className="text-sm font-normal text-text-secondary">{label}</span>
      <span className="tabular-nums text-2xl leading-tight font-medium tracking-tight text-foreground">
        {value}
      </span>
      {context ? (
        <span className="text-xs font-normal text-muted-foreground">
          {context}
        </span>
      ) : null}
    </div>
  );
}
