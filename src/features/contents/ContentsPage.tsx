import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, Layers, MoreHorizontal, Pencil, Plus, Power, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ContentTypeIcon } from "@/components/ContentTypeIcon";
import { EmptyState, ErrorState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CONTENT_TYPE_ORDER, CONTENT_TYPES } from "@/domain/content-types";
import { contentStatus, type ContentStatus } from "@/domain/playlist";
import type { Content, ContentType } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { formatDate, formatDuration } from "@/lib/format";
import { mediaPublicUrl } from "@/lib/media-url";
import { supabase } from "@/lib/supabase";
import { youtubeThumbnail } from "@/lib/youtube";
import { useCurrentGym } from "../gym/GymProvider";
import { keys, usageCount, useContents } from "../queries";
import { ContentFormDialog } from "./ContentFormDialog";

const STATUS: Record<ContentStatus, { label: string; variant: "success" | "warning" | "muted" | "danger" }> = {
  live: { label: "No ar", variant: "success" },
  scheduled: { label: "Agendado", variant: "warning" },
  expired: { label: "Encerrado", variant: "muted" },
  inactive: { label: "Desativado", variant: "muted" },
};

function thumbnailFor(c: Content): string | null {
  if (c.type === "youtube" && c.data.video_id) return youtubeThumbnail(String(c.data.video_id));
  if (c.media) return mediaPublicUrl(c.media.kind === "image" ? c.media.storage_path : c.media.thumbnail_path);
  return null;
}

function describe(c: Content): string {
  if (c.play_full && (c.type === "video" || c.type === "youtube")) return "Até o fim do vídeo";
  return formatDuration(c.duration_seconds);
}

function validity(c: Content): string | null {
  if (c.starts_at && c.ends_at) return `${formatDate(c.starts_at)} a ${formatDate(c.ends_at)}`;
  if (c.starts_at) return `A partir de ${formatDate(c.starts_at)}`;
  if (c.ends_at) return `Até ${formatDate(c.ends_at)}`;
  return null;
}

export function ContentsPage() {
  const gym = useCurrentGym();
  const contents = useContents(gym.id);
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<ContentType | "all">("all");
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Content | null>(null);
  const [removing, setRemoving] = useState<(Content & { usage: { count: number }[] }) | null>(null);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: keys.contents(gym.id) });
    void queryClient.invalidateQueries({ queryKey: keys.playlists(gym.id) });
  };

  const toggle = useMutation({
    mutationFn: async (c: Content) => {
      const { error } = await supabase.from("contents").update({ is_active: !c.is_active }).eq("id", c.id);
      if (error) throw error;
      return !c.is_active;
    },
    onSuccess: (active) => {
      toast.success(active ? "Conteúdo ativado" : "Conteúdo desativado. Sai das TVs em segundos.");
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const duplicate = useMutation({
    mutationFn: async (c: Content) => {
      const { error } = await supabase.from("contents").insert({
        gym_id: gym.id,
        type: c.type,
        title: `${c.title} (cópia)`.slice(0, 160),
        data: c.data,
        media_id: c.media_id,
        duration_seconds: c.duration_seconds,
        play_full: c.play_full,
        starts_at: c.starts_at,
        ends_at: c.ends_at,
        is_active: c.is_active,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Cópia criada");
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: async (c: Content) => {
      const { error } = await supabase.from("contents").delete().eq("id", c.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Conteúdo excluído");
      setRemoving(null);
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const all = contents.data ?? [];
  const counts = useMemo(() => {
    const map = new Map<ContentType, number>();
    for (const c of all) map.set(c.type, (map.get(c.type) ?? 0) + 1);
    return map;
  }, [all]);

  const term = search.trim().toLowerCase();
  const list = all.filter((c) => (filter === "all" || c.type === filter) && (!term || c.title.toLowerCase().includes(term)));

  return (
    <>
      <PageHeader
        title="Conteúdos"
        description="Tudo o que pode aparecer nas TVs. Depois de criar, adicione o conteúdo a uma playlist."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus />
            Novo conteúdo
          </Button>
        }
      />

      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as ContentType | "all")} className="min-w-0 flex-1">
          <TabsList>
            <TabsTrigger value="all">
              Todos <span className="text-subtle-foreground tabular">{all.length}</span>
            </TabsTrigger>
            {CONTENT_TYPE_ORDER.filter((t) => counts.get(t)).map((t) => (
              <TabsTrigger key={t} value={t}>
                <span className="size-2 rounded-full" style={{ background: CONTENT_TYPES[t].plate }} aria-hidden />
                {CONTENT_TYPES[t].label} <span className="text-subtle-foreground tabular">{counts.get(t)}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="relative md:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle-foreground" />
          <Input placeholder="Buscar pelo nome" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" aria-label="Buscar conteúdo" />
        </div>
      </div>

      {contents.error && <ErrorState error={errorMessage(contents.error)} onRetry={() => void contents.refetch()} />}

      {contents.isLoading ? (
        <div className="grid gap-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[74px]" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={all.length === 0 ? "Nenhum conteúdo ainda" : "Nada encontrado"}
          description={
            all.length === 0
              ? "Comece por um vídeo do YouTube, uma promoção ou um aviso. Leva menos de um minuto."
              : "Tente outro nome ou outro tipo."
          }
          action={
            all.length === 0 && (
              <Button onClick={() => setFormOpen(true)}>
                <Plus />
                Criar o primeiro conteúdo
              </Button>
            )
          }
        />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {list.map((c) => {
            const status = contentStatus(c);
            const thumb = thumbnailFor(c);
            const uses = usageCount(c);
            const period = validity(c);
            return (
              <li key={c.id} className="flex items-center gap-3 px-3 py-3 sm:gap-4 sm:px-4">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(c);
                    setFormOpen(true);
                  }}
                  className="relative hidden aspect-video w-24 shrink-0 overflow-hidden rounded-md border border-border bg-background sm:block cursor-pointer"
                  aria-label={`Editar ${c.title}`}
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt=""
                      loading="lazy"
                      className="size-full object-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  ) : (
                    <span className="grid size-full place-items-center">
                      <ContentTypeIcon type={c.type} />
                    </span>
                  )}
                  <span className="absolute inset-x-0 bottom-0 h-[3px]" style={{ background: CONTENT_TYPES[c.type].plate }} />
                </button>
                <ContentTypeIcon type={c.type} className="sm:hidden" />
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    className="block max-w-full truncate text-left text-[14px] font-medium hover:underline underline-offset-4 cursor-pointer"
                    onClick={() => {
                      setEditing(c);
                      setFormOpen(true);
                    }}
                  >
                    {c.title}
                  </button>
                  <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
                    {CONTENT_TYPES[c.type].label}, {describe(c).toLowerCase()}
                    {period ? `. ${period}` : ""}
                  </p>
                </div>
                <div className="hidden shrink-0 text-right text-[12.5px] text-muted-foreground md:block">
                  {uses === 0 ? <span className="text-subtle-foreground">Fora de playlists</span> : uses === 1 ? "Em 1 bloco" : `Em ${uses} blocos`}
                </div>
                <Badge variant={STATUS[status].variant} className="shrink-0">
                  {STATUS[status].label}
                </Badge>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Ações de ${c.title}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem
                      onSelect={() => {
                        setEditing(c);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil />
                      Editar
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => duplicate.mutate(c)}>
                      <Copy />
                      Duplicar
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => toggle.mutate(c)}>
                      <Power />
                      {c.is_active ? "Desativar" : "Ativar"}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem destructive onSelect={() => setRemoving(c)}>
                      <Trash2 />
                      Excluir
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ul>
      )}

      <ContentFormDialog open={formOpen} onOpenChange={setFormOpen} content={editing} />
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Excluir “${removing?.title}”?`}
        description={
          removing && usageCount(removing) > 0
            ? `Ele também sai de ${usageCount(removing) === 1 ? "1 bloco de playlist" : `${usageCount(removing)} blocos de playlist`}. O histórico de exibições é mantido.`
            : "O histórico de exibições é mantido nos relatórios."
        }
        confirmLabel="Excluir conteúdo"
        destructive
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </>
  );
}
