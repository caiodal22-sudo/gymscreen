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
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, GripVertical, ListVideo, Pencil, Play, Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ContentTypeIcon } from "@/components/ContentTypeIcon";
import { EmptyState, ErrorState } from "@/components/EmptyState";
import { PlaylistTimeline } from "@/components/PlaylistTimeline";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { CONTENT_TYPES } from "@/domain/content-types";
import { contentStatus, totalDuration } from "@/domain/playlist";
import type { Content, PlaylistItem } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { formatClock, formatDuration } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { ContentFormDialog } from "../contents/ContentFormDialog";
import { useCurrentGym } from "../gym/GymProvider";
import { keys, PLAYLIST_ITEMS_SELECT, useContents, usePlaylist } from "../queries";
import { PlaylistNameDialog } from "./PlaylistNameDialog";
import { PlaylistPreviewDialog } from "./PlaylistPreviewDialog";

const STATUS_NOTE = { scheduled: "Agendado", expired: "Encerrado", inactive: "Desativado" } as const;

function DurationField({ item, onCommit }: { item: PlaylistItem; onCommit: (value: number | null) => void }) {
  const content = item.content!;
  const toEnd = content.play_full && (content.type === "video" || content.type === "youtube");
  const [value, setValue] = useState(item.duration_seconds?.toString() ?? "");
  useEffect(() => setValue(item.duration_seconds?.toString() ?? ""), [item.duration_seconds]);

  if (toEnd) {
    return (
      <span className="w-[88px] text-right text-[12.5px] text-muted-foreground tabular">
        {content.type === "video" && content.media?.duration_seconds ? formatClock(Number(content.media.duration_seconds)) : "Até o fim"}
      </span>
    );
  }

  const commit = () => {
    const trimmed = value.trim();
    if (!trimmed) return onCommit(null);
    const n = Math.round(Number(trimmed));
    if (!Number.isFinite(n) || n < 3 || n > 7200) {
      toast.error("Tempo entre 3 e 7200 segundos.");
      setValue(item.duration_seconds?.toString() ?? "");
      return;
    }
    if (n !== item.duration_seconds) onCommit(n === content.duration_seconds ? null : n);
  };

  return (
    <label className="flex items-center gap-1.5">
      <span className="sr-only">Tempo na tela em segundos</span>
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        placeholder={String(content.duration_seconds)}
        inputMode="numeric"
        className="h-8 w-16 text-right tabular"
      />
      <span className="text-[12.5px] text-muted-foreground">s</span>
    </label>
  );
}

function SortableRow({
  item,
  index,
  onToggle,
  onDuration,
  onRemove,
  onEditContent,
}: {
  item: PlaylistItem;
  index: number;
  onToggle: (enabled: boolean) => void;
  onDuration: (value: number | null) => void;
  onRemove: () => void;
  onEditContent: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const content = item.content!;
  const status = contentStatus(content);

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "relative flex items-center gap-1.5 bg-surface px-1.5 py-2.5 sm:gap-3 sm:px-3",
        isDragging && "z-10 rounded-lg shadow-2xl ring-1 ring-input",
        !item.is_enabled && "opacity-55",
      )}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        className="grid size-8 shrink-0 cursor-grab touch-none place-items-center rounded-md text-subtle-foreground hover:bg-raised hover:text-foreground active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-ring"
        aria-label={`Mover ${content.title}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </button>
      <span className="hidden w-5 shrink-0 text-right text-[12.5px] text-subtle-foreground tabular sm:inline">{index + 1}</span>
      <ContentTypeIcon type={content.type} className="hidden sm:inline-flex" />
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onEditContent} className="block max-w-full truncate text-left text-[14px] font-medium hover:underline underline-offset-4 cursor-pointer">
          {content.title}
        </button>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
          {CONTENT_TYPES[content.type].label}
          {status !== "live" && (
            <Badge variant={status === "scheduled" ? "warning" : "muted"} className="px-1">
              <span>
                {STATUS_NOTE[status]}
                <span className="hidden sm:inline">, não toca agora</span>
              </span>
            </Badge>
          )}
        </p>
      </div>
      <DurationField item={item} onCommit={onDuration} />
      <Switch checked={item.is_enabled} onCheckedChange={onToggle} aria-label={item.is_enabled ? "Pular este item" : "Incluir este item"} />
      <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label={`Tirar ${content.title} da playlist`}>
        <Trash2 />
      </Button>
    </li>
  );
}

function AddContentSheet({
  open,
  onOpenChange,
  contents,
  inPlaylist,
  onAdd,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contents: Content[];
  inPlaylist: Set<string>;
  onAdd: (content: Content) => void;
  onCreate: () => void;
}) {
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const list = contents.filter((c) => !term || c.title.toLowerCase().includes(term));

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <div className="border-b border-border px-5 pb-4 pt-5">
          <SheetTitle className="text-[17px] font-semibold semi-condensed">Adicionar conteúdo</SheetTitle>
          <SheetDescription className="mt-1 text-[13px] text-muted-foreground">Toque para colocar no fim da playlist.</SheetDescription>
          <div className="relative mt-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle-foreground" />
            <Input autoFocus placeholder="Buscar" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" aria-label="Buscar conteúdo" />
          </div>
        </div>
        <ul className="flex-1 overflow-y-auto p-2">
          {list.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onAdd(c)}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-raised cursor-pointer focus-visible:outline-2 focus-visible:outline-ring"
              >
                <ContentTypeIcon type={c.type} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{c.title}</span>
                  <span className="block text-[12px] text-muted-foreground">
                    {CONTENT_TYPES[c.type].label}
                    {inPlaylist.has(c.id) ? ", já está na playlist" : ""}
                  </span>
                </span>
                <Plus className="size-4 shrink-0 text-muted-foreground" />
              </button>
            </li>
          ))}
          {list.length === 0 && <p className="px-3 py-6 text-[13px] text-muted-foreground">Nenhum conteúdo encontrado.</p>}
        </ul>
        <div className="border-t border-border p-4">
          <Button variant="secondary" className="w-full" onClick={onCreate}>
            <Plus />
            Criar conteúdo novo
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function PlaylistEditorPage() {
  const { id = "" } = useParams();
  const gym = useCurrentGym();
  const playlist = usePlaylist(id);
  const contents = useContents(gym.id);
  const queryClient = useQueryClient();
  const [items, setItems] = useState<PlaylistItem[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [editingContent, setEditingContent] = useState<Content | null>(null);
  const [creatingContent, setCreatingContent] = useState(false);

  useEffect(() => {
    if (playlist.data) setItems(playlist.data.items);
  }, [playlist.data]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: keys.playlist(id) });
    void queryClient.invalidateQueries({ queryKey: keys.playlists(gym.id) });
    void queryClient.invalidateQueries({ queryKey: keys.contents(gym.id) });
  };

  const onError = (e: unknown) => {
    toast.error(errorMessage(e));
    refresh();
  };

  const reorder = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.rpc("reorder_playlist_items", { p_playlist_id: id, p_item_ids: ids });
      if (error) throw error;
    },
    onSuccess: refresh,
    onError,
  });

  const updateItem = useMutation({
    mutationFn: async ({ itemId, patch }: { itemId: string; patch: Partial<Pick<PlaylistItem, "duration_seconds" | "is_enabled">> }) => {
      const { error } = await supabase.from("playlist_items").update(patch).eq("id", itemId);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError,
  });

  const removeItem = useMutation({
    mutationFn: async (itemId: string) => {
      const { error } = await supabase.from("playlist_items").delete().eq("id", itemId);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError,
  });

  const addItem = useMutation({
    mutationFn: async (content: Content) => {
      const position = items.length ? Math.max(...items.map((i) => i.position)) + 1 : 0;
      const { data, error } = await supabase
        .from("playlist_items")
        .insert({ gym_id: gym.id, playlist_id: id, content_id: content.id, position })
        .select(PLAYLIST_ITEMS_SELECT)
        .single();
      if (error) throw error;
      return data as unknown as PlaylistItem;
    },
    onSuccess: (item) => {
      setItems((prev) => [...prev, item]);
      toast.success(`“${item.content?.title}” adicionado`);
      refresh();
    },
    onError,
  });

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = items.findIndex((i) => i.id === active.id);
    const to = items.findIndex((i) => i.id === over.id);
    const next = arrayMove(items, from, to).map((item, i) => ({ ...item, position: i }));
    setItems(next);
    reorder.mutate(next.map((i) => i.id));
  };

  const patchLocal = (itemId: string, patch: Partial<PlaylistItem>) =>
    setItems((prev) => prev.map((i) => (i.id === itemId ? { ...i, ...patch } : i)));

  const total = totalDuration(items);
  const enabledCount = items.filter((i) => i.is_enabled).length;
  const inPlaylist = useMemo(() => new Set(items.map((i) => i.content_id)), [items]);
  const saving = reorder.isPending || updateItem.isPending || removeItem.isPending || addItem.isPending;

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
            {enabledCount === 0 ? "Sem itens ativos" : `${enabledCount} ${enabledCount === 1 ? "item" : "itens"}, ${formatDuration(total)} por volta`}
            <span className="ml-2 text-subtle-foreground">{saving ? "Salvando…" : "Alterações salvas automaticamente"}</span>
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setPreviewOpen(true)} disabled={enabledCount === 0}>
            <Play />
            Pré-visualizar
          </Button>
          <Button onClick={() => setAddOpen(true)}>
            <Plus />
            Adicionar conteúdo
          </Button>
        </div>
      </header>

      <PlaylistTimeline items={items} height="h-3.5" className="mb-6" />

      {items.length === 0 ? (
        <EmptyState
          icon={ListVideo}
          title="Playlist vazia"
          description="Adicione conteúdos e arraste para definir a ordem. A playlist toca em loop."
          action={
            <Button onClick={() => setAddOpen(true)}>
              <Plus />
              Adicionar conteúdo
            </Button>
          }
        />
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
            <ol className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
              {items.map((item, index) =>
                item.content ? (
                  <SortableRow
                    key={item.id}
                    item={item}
                    index={index}
                    onToggle={(enabled) => {
                      patchLocal(item.id, { is_enabled: enabled });
                      updateItem.mutate({ itemId: item.id, patch: { is_enabled: enabled } });
                    }}
                    onDuration={(value) => {
                      patchLocal(item.id, { duration_seconds: value });
                      updateItem.mutate({ itemId: item.id, patch: { duration_seconds: value } });
                    }}
                    onRemove={() => {
                      setItems((prev) => prev.filter((i) => i.id !== item.id));
                      removeItem.mutate(item.id);
                    }}
                    onEditContent={() => setEditingContent(item.content!)}
                  />
                ) : null,
              )}
            </ol>
          </SortableContext>
        </DndContext>
      )}

      {items.length > 0 && (
        <p className="mt-3 text-[12.5px] text-subtle-foreground">
          Tempo vazio usa o tempo padrão do conteúdo. Arraste pela alça ou use Tab e espaço no teclado para mover.
        </p>
      )}

      <AddContentSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        contents={contents.data ?? []}
        inPlaylist={inPlaylist}
        onAdd={(c) => addItem.mutate(c)}
        onCreate={() => {
          setAddOpen(false);
          setCreatingContent(true);
        }}
      />
      <PlaylistPreviewDialog open={previewOpen} onOpenChange={setPreviewOpen} gym={gym} name={playlist.data.name} items={items} />
      <PlaylistNameDialog open={renaming} onOpenChange={setRenaming} playlist={playlist.data} />
      <ContentFormDialog
        open={Boolean(editingContent) || creatingContent}
        onOpenChange={(o) => {
          if (!o) {
            setEditingContent(null);
            setCreatingContent(false);
            refresh();
          }
        }}
        content={editingContent}
      />
    </>
  );
}
