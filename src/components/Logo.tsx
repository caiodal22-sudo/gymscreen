import { cn } from "@/lib/utils";

/** Marca: uma tela com uma barra olímpica atravessando. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-6", className)} aria-hidden>
      <rect x="4" y="7" width="24" height="17" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M12 28h8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="1.5" y="13" width="29" height="3" rx="1.5" fill="var(--color-accent)" />
      <rect x="7" y="10.5" width="2.6" height="8" rx="1" fill="var(--color-accent)" />
      <rect x="22.4" y="10.5" width="2.6" height="8" rx="1" fill="var(--color-accent)" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-foreground", className)}>
      <LogoMark />
      <span className="text-[17px] font-bold condensed tracking-tight">GymScreen</span>
    </span>
  );
}
