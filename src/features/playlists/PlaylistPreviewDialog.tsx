import { SkipForward } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { PlaylistTimeline } from "@/components/PlaylistTimeline";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CONTENT_TYPES } from "@/domain/content-types";
import { blockAsTimed } from "@/domain/playlist";
import type { Gym, PlaylistItem } from "@/domain/types";
import { Overlay } from "@/player/Overlay";
import { Sequencer, type SequencerHandle } from "@/player/Sequencer";
import { IdleSlide } from "@/player/slides/IdleSlide";
import { Stage } from "@/player/Stage";
import type { PlayableItem } from "@/player/types";
import { brandFromGym, blockToPlayable } from "../contents/playable";

/**
 * Toca o roteiro com o mesmo motor da TV (sem som e sem registrar exibições).
 * O rodízio dos blocos fica só nesta prévia; não muda a vez nas TVs.
 */
export function PlaylistPreviewDialog({
  open,
  onOpenChange,
  gym,
  name,
  blocks,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  gym: Gym;
  name: string;
  blocks: PlaylistItem[];
}) {
  const ref = useRef<SequencerHandle>(null);
  const [current, setCurrent] = useState<PlayableItem | null>(null);
  const brand = useMemo(() => brandFromGym(gym, true), [gym]);
  const playable = useMemo(
    () => blocks.filter((b) => b.is_enabled).map((b) => blockToPlayable(b)).filter((b) => b.choices.length > 0),
    [blocks],
  );
  const timeline = useMemo(() => blocks.map((b) => ({ id: b.id, ...blockAsTimed(b) })), [blocks]);
  const currentBlock = current ? blocks.find((b) => b.id === current.blockKey) : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>Prévia: {name}</DialogTitle>
          <DialogDescription>Mesmo motor de reprodução da TV, sem som.</DialogDescription>
        </DialogHeader>
        {open && (
          <Stage className="aspect-video w-full rounded-lg">
            <Sequencer
              ref={ref}
              blocks={playable}
              brand={brand}
              online
              preview
              onItemStart={setCurrent}
              idle={<IdleSlide brand={brand} message="Playlist vazia" />}
            />
            <Overlay brand={brand} offline={false} hideLogo={current?.type === "promotion"} />
          </Stage>
        )}
        <PlaylistTimeline items={timeline} activeId={current?.blockKey} height="h-2" />
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-[13.5px]">
            {current ? (
              <>
                <span className="text-muted-foreground">{currentBlock?.title ? `${currentBlock.title}: ` : `${CONTENT_TYPES[current.type].label}: `}</span>
                {current.title}
              </>
            ) : (
              <span className="text-muted-foreground">Carregando…</span>
            )}
          </p>
          <Button variant="secondary" size="sm" onClick={() => ref.current?.skip()}>
            <SkipForward />
            Próximo
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
