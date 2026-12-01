import { Slide } from "@/player/slides/Slide";
import { Stage } from "@/player/Stage";
import type { Brand, PlayableItem } from "@/player/types";
import { cn } from "@/lib/utils";

const noop = () => undefined;

/** Um conteúdo exatamente como aparece na TV (mesmos componentes do player). */
export function ContentPreview({ item, brand, className }: { item: PlayableItem | null; brand: Brand; className?: string }) {
  return (
    <Stage className={cn("aspect-video w-full rounded-lg border border-border", className)}>
      {item ? (
        <Slide
          key={`${item.type}:${item.media?.url ?? ""}:${item.type === "youtube" ? item.data.video_id : ""}`}
          item={item}
          brand={brand}
          mediaUrl={item.media?.url ?? null}
          backgroundUrl={item.backgroundUrl ?? null}
          plannedMs={item.durationSeconds * 1000}
          preview
          onReady={noop}
          onEnded={noop}
          onError={noop}
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center bg-[#111214] text-[44px] text-white/40">Prévia</div>
      )}
    </Stage>
  );
}
