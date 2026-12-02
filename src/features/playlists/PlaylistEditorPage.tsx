import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowLeft, ChevronRight, GripVertical, ListVideo, Pencil, Play, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { EmptyState, ErrorState } from "@/components/EmptyState";
import { PlaylistTimeline } from "@/components/PlaylistTimeline";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { BLOCK_SOURCES, DEFAULT_BLOCK_SECONDS } from "@/domain/blocks";
import { blockAsTimed, liveBlockContents, roteiroDuration } from "@/domain/playlist";
import type { Content, PlaylistItem } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useCurrentGym } from "../gym/GymProvider";
import { useContents, usePlaylist } from "../queries";
import { BlockSheet, blockDisplayTitle, blockNumber, ContentThumb } from "./BlockSheet";
import { PlaylistNameDialog } from "./PlaylistNameDialog";
import { PlaylistPreviewDialog } from "./PlaylistPreviewDialog";
import { useRoteiroMutations } from "./useRoteiro";

function rotationNote(block: PlaylistItem, live: number): string {
  if (live === 0) return block.feeds?.some((f) => f.is_enabled) ? "Aguardando a fonte automática" : "Vazio: a TV pula este bloco";
  if (live === 1) return "1 item";
  const order = block.rotation === "shuffle" ? "sorteado a cada volta" : "um por volta";
  return `${live} itens, ${order}`;
}

function BlockRow({
  block,
  index,
  onOpen,
  onToggle,
}: {
  block: PlaylistItem;
  index: number;
  onOpen: () => void;
  onToggle: (enabled: boolean) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: block.id });
  const source = BLOCK_SOURCES[block.source];
  const live = liveBlockContents(block) as Content[];
  const timed = blockAsTimed(block);
  const seconds = timed.content ? (block.duration_seconds ?? timed.content.duration_seconds) : block.duration_seconds;
  const title = blockDisplayTitle(block);
  const empty = live.length === 0;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "relative flex items-center gap-1.5 bg-surface px-1.5 py-3 sm:gap-3 sm:px-3",
        isDragging && "z-10 rounded-lg shadow-2xl ring-1 ring-input",
        !block.is_enabled && "opacity-55",
      )}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        className="grid size-8 shrink-0 cursor-grab touch-none place-items-center rounded-md text-subtle-foreground hover:bg-raised hover:text-foreground active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-ring"
        aria-label={`Mover bloco ${blockNumber(index)}, ${title}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </button>
      <span className="w-6 shrink-0 text-[15px] font-bold text-subtle-foreground tabular condensed sm:w-7 sm:text-[17px]">{blockNumber(index)}</span>

      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md text-left focus-visible:outline-2 focus-visible:outline-ring">
        <span className="min-w-0 flex-1">
          <span className="flex items-start gap-2 sm:items-center">
            <span className="mt-[7px] size-2.5 shrink-0 rounded-full sm:mt-0" style={{ background: source.plate }} aria-hidden />
            <span className="line-clamp-2 text-[14.5px] font-semibold sm:truncate">{title}</span>
          </span>
          <span className="mt-0.5 block truncate text-[12.5px] text-muted-foreground">
            {source.label}
            {block.source === "instagram" && block.source_handle ? ` ${block.source_handle}` : ""}
            {block.purpose ? ` · ${block.purpose}` : ""}
          </span>
          <span className={cn("mt-0.5 block text-[12.5px]", empty ? "text-accent" : "text-subtle-foreground")}>
            {rotationNote(block, live.length)}
            {!empty && block.resume && live.some((c) => c.type === "video" || c.type === "youtube") ? ", vídeos continuam de onde pararam" : ""}
            {block.feeds?.some((f) => f.is_enabled) ? ", atualiza sozinho" : ""}
          </span>
        </span>
        <span className="hidden shrink-0 gap-1.5 md:flex" aria-hidden>
          {live.slice(0, 3).map((c) => (
            <ContentThumb key={c.id} content={c} className="h-10" />
          ))}
        </span>
        <span className="w-10 shrink-0 text-right text-[13px] text-muted-foreground tabular sm:w-12">{seconds ? `${seconds} s` : "—"}</span>
        <ChevronRight className="hidden size-4 shrink-0 text-subtle-foreground sm:block" aria-hidden />
      </button>
      <Switch checked={block.is_enabled} onCheckedChange={onToggle} aria-label={block.is_enabled ? `Pular o bloco ${title}` : `Incluir o bloco ${title}`} />
    </li>
  );
}

export function PlaylistEditorPage() {
  const { id = "" } = useParams();
  const gym = useCurrentGym();
  const playlist = usePlaylist(id);
  const contents = useContents(gym.id);
  const m = useRoteiroMutations(id, gym.id);
  const [blocks, setBlocks] = useState<PlaylistItem[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);

  useEffect(() => {
    if (playlist.data) setBlocks(playlist.data.items);
  }, [playlist.data]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const patchLocal = (blockId: string, patch: Partial<PlaylistItem>) =>
    setBlocks((prev) => prev.map((b) => (b.id === blockId ? { ...b, ...patch } : b)));

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = blocks.findIndex((b) => b.id === active.id);
    const to = blocks.findIndex((b) => b.id === over.id);
    const next = arrayMove(blocks, from, to).map((b, i) => ({ ...b, position: i }));
    setBlocks(next);
    m.reorderBlocks.mutate(next.map((b) => b.id));
  };

  const addBlock = () => {
    const position = blocks.length ? Math.max(...blocks.map((b) => b.position)) + 1 : 0;
    m.createBlock.mutate(
      { position, title: "Novo bloco", source: "mixed", duration_seconds: DEFAULT_BLOCK_SECONDS },
      {
        onSuccess: (block) => {
          setBlocks((prev) => [...prev, { ...block, contents: block.contents ?? [] }]);
          setOpenId(block.id);
        },
      },
    );
  };

  const total = roteiroDuration(blocks);
  const playing = blocks.filter((b) => b.is_enabled && liveBlockContents(b).length > 0).length;
  const timeline = useMemo(() => blocks.map((b) => ({ id: b.id, ...blockAsTimed(b) })), [blocks]);
  const saving = [m.reorderBlocks, m.updateBlock, m.createBlock, m.deleteBlock, m.updateLink, m.removeLink, m.reorderLinks, m.addFromLibrary, m.createInBlock].some(
    (x) => x.isPending,
  );
  const openIndex = blocks.findIndex((b) => b.id === openId);
  const openBlock = openIndex >= 0 ? blocks[openIndex] : null;

  if (playlist.isLoading) {
    return (
      <div className="grid gap-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (playlist.error) return <ErrorState error={errorMessage(playlist.error)} onRetry={() => void playlist.refetch()} />;
  if (!playlist.data) {
    return (
      <EmptyState
        icon={ListVideo}
        title="Playlist não encontrada"
        description="Ela pode ter sido excluída por outra pessoa da equipe."
        action={
          <Button asChild variant="secondary">
            <Link to="/playlists">Ver playlists</Link>
          </Button>
        }
      />
    );
  }

  return (
    <>
      <Link to="/playlists" className="mb-4 inline-flex items-center gap-1.5 rounded-sm text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />
        Playlists
      </Link>

      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-[26px] font-bold leading-tight">{playlist.data.name}</h1>
            <Button variant="ghost" size="icon-sm" onClick={() => setRenaming(true)} aria-label="Renomear playlist">
              <Pencil />
            </Button>
          </div>
          <p className="mt-1 text-[14px] text-muted-foreground" aria-live="polite">
            {playing === 0
              ? "Nenhum bloco com conteúdo"
              : `${playing} ${playing === 1 ? "bloco" : "blocos"} no ar, ${formatDuration(total)} por volta`}
            <span className="ml-2 text-subtle-foreground">{saving ? "Salvando…" : "Alterações salvas automaticamente"}</span>
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setPreviewOpen(true)} disabled={playing === 0}>
            <Play />
            Pré-visualizar
          </Button>
          <Button onClick={addBlock} loading={m.createBlock.isPending}>
            <Plus />
            Novo bloco
          </Button>
        </div>
      </header>

      <PlaylistTimeline items={timeline} height="h-3.5" className="mb-6" />

      {blocks.length === 0 ? (
        <EmptyState
          icon={ListVideo}
          title="Playlist vazia"
          description="Crie blocos e coloque conteúdos em cada um. A TV toca os blocos em ordem e, a cada volta, mostra o próximo item de cada bloco."
          action={
            <Button onClick={addBlock}>
              <Plus />
              Novo bloco
            </Button>
          }
        />
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
            <ol className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
              {blocks.map((block, index) => (
                <BlockRow
                  key={block.id}
                  block={block}
                  index={index}
                  onOpen={() => setOpenId(block.id)}
                  onToggle={(enabled) => {
                    patchLocal(block.id, { is_enabled: enabled });
                    m.updateBlock.mutate({ id: block.id, patch: { is_enabled: enabled } });
                  }}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}

      {blocks.length > 0 && (
        <p className="mt-3 text-[12.5px] text-subtle-foreground">
          Toque num bloco para trocar a fonte, o tempo e os itens. Arraste pela alça (ou Tab e espaço no teclado) para mudar a ordem.
        </p>
      )}

      <BlockSheet
        block={openBlock}
        index={openIndex}
        playlistId={id}
        gymId={gym.id}
        contents={contents.data ?? []}
        open={Boolean(openBlock)}
        onOpenChange={(o) => !o && setOpenId(null)}
        onLocalChange={patchLocal}
      />
      <PlaylistPreviewDialog open={previewOpen} onOpenChange={setPreviewOpen} gym={gym} name={playlist.data.name} blocks={blocks} />
      <PlaylistNameDialog open={renaming} onOpenChange={setRenaming} playlist={playlist.data} />
    </>
  );
}
