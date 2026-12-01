import type { LucideIcon } from "lucide-react";
import type * as React from "react";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-start gap-3 rounded-xl border border-dashed border-border px-6 py-10 sm:items-center sm:text-center", className)}>
      {Icon && <Icon className="size-6 text-subtle-foreground" aria-hidden />}
      <div className="grid gap-1">
        <p className="text-[15px] font-semibold">{title}</p>
        {description && <p className="max-w-[52ch] text-[13.5px] text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-[13.5px]">
      <span>{error}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="font-medium underline underline-offset-4 cursor-pointer">
          Tentar de novo
        </button>
      )}
    </div>
  );
}
