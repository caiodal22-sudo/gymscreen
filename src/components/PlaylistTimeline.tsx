import { CONTENT_TYPES } from "@/domain/content-types";
import { effectiveDuration, type TimedItem } from "@/domain/playlist";
import type { ContentType } from "@/domain/types";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

interface TimelineItem extends TimedItem {
  id: string;
  content?: (TimedItem["content"] & { type: ContentType; title?: string }) | null;
}

/**
 * A playlist como uma barra carregada: cada segmento é um item, com largura
 * proporcional ao tempo de tela e a cor da anilha do tipo de conteúdo.
 */
export function PlaylistTimeline({
  items,
  className,
  height = "h-2.5",
  activeId,
}: {
  items: TimelineItem[];
  className?: string;
  height?: string;
  activeId?: string | null;
}) {
  const enabled = items.filter((i) => i.is_enabled !== false && i.content);
  const total = enabled.reduce((s, i) => s + effectiveDuration(i), 0);

  if (enabled.length === 0) {
    return <div className={cn("w-full rounded-full bg-raised", height, className)} aria-label="Playlist vazia" />;
  }

  return (
    <div
      className={cn("flex w-full gap-[3px]", height, className)}
      role="img"
      aria-label={`${enabled.length} itens, ${formatDuration(total)} no total`}
    >
      {enabled.map((item) => {
        const d = effectiveDuration(item);
        const type = item.content!.type;
        return (
          <span
            key={item.id}
            title={`${item.content?.title ?? CONTENT_TYPES[type].label} · ${formatDuration(d)}`}
            className={cn(
              "h-full min-w-[3px] rounded-[2px] transition-opacity first:rounded-l-full last:rounded-r-full",
              activeId && activeId !== item.id && "opacity-35",
            )}
            style={{ flexGrow: Math.max(d, 1), flexBasis: 0, background: CONTENT_TYPES[type].plate }}
          />
        );
      })}
    </div>
  );
}
