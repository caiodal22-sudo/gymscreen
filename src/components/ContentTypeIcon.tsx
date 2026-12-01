import { Film, Image, Megaphone, MonitorPlay, QrCode, Quote, Tag, type LucideIcon } from "lucide-react";
import { CONTENT_TYPES } from "@/domain/content-types";
import type { ContentType } from "@/domain/types";
import { cn } from "@/lib/utils";

export const CONTENT_ICONS: Record<ContentType, LucideIcon> = {
  youtube: MonitorPlay,
  video: Film,
  image: Image,
  announcement: Megaphone,
  promotion: Tag,
  quote: Quote,
  qrcode: QrCode,
};

/** Disco na cor da anilha do tipo + ícone. */
export function ContentTypeIcon({ type, className }: { type: ContentType; className?: string }) {
  const Icon = CONTENT_ICONS[type];
  return (
    <span
      className={cn("inline-flex size-7 shrink-0 items-center justify-center rounded-full border-2 bg-background", className)}
      style={{ borderColor: CONTENT_TYPES[type].plate }}
      aria-hidden
    >
      <Icon className="size-3.5 text-foreground" />
    </span>
  );
}

export function ContentTypeLabel({ type }: { type: ContentType }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
      <span className="size-2 rounded-full" style={{ background: CONTENT_TYPES[type].plate }} aria-hidden />
      {CONTENT_TYPES[type].label}
    </span>
  );
}
