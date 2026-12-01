import { cn } from "@/lib/utils";

export const ONLINE_WINDOW_MS = 90_000;

export function isOnline(lastSeen: string | null | undefined, now = Date.now()): boolean {
  return Boolean(lastSeen && now - new Date(lastSeen).getTime() < ONLINE_WINDOW_MS);
}

export function StatusDot({ online, className }: { online: boolean; className?: string }) {
  return (
    <span className={cn("relative inline-flex size-2.5", className)} aria-hidden>
      {online && <span className="absolute inset-0 animate-ping rounded-full bg-success/60 [animation-duration:2.5s]" />}
      <span className={cn("relative inline-flex size-2.5 rounded-full", online ? "bg-success" : "bg-subtle-foreground")} />
    </span>
  );
}
