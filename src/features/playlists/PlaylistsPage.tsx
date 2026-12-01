import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ListVideo, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { PlaylistTimeline } from "@/components/PlaylistTimeline";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { blockAsTimed, liveBlockContents, roteiroDuration } from "@/domain/playlist";
import type { Playlist } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { formatDuration } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { useCurrentGym } from "../gym/GymProvider";
import { keys, usePlaylists, useSchedules, useScreens, type PlaylistWithItems } from "../queries";
import { NewPlaylistDialog } from "./NewPlaylistDialog";
import { PlaylistNameDialog } from "./PlaylistNameDialog";

export function PlaylistsPage() {
  const gym = useCurrentGym();
  const playlists = usePlaylists(gym.id);
  const screens = useScreens(gym.id);
  const schedules = useSchedules(gym.id);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<Playlist | null>(null);
  const [removing, setRemoving] = useState<PlaylistWithItems | null>(null);

  const remove = useMutation({
    mutationFn: async (p: Playlist) => {
      const { error } = await supabase.from("playlists").delete().eq("id", p.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Playlist excluída");
      setRemoving(null);
      void queryClient.invalidateQueries({ queryKey: keys.playlists(gym.id) });
      void queryClient.invalidateQueries({ queryKey: keys.schedules(gym.id) });
      void queryClient.invalidateQueries({ queryKey: keys.screens(gym.id) });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const usedBy = (id: string) => {
    const tvs = (screens.data ?? []).filter((s) => s.default_playlist_id === id).length;
    const rules = (schedules.data ?? []).filter((s) => s.playlist_id === id).length;
    const parts = [];
    if (tvs) parts.push(tvs === 1 ? "padrão de 1 TV" : `padrão de ${tvs} TVs`);
    if (rules) parts.push(rules === 1 ? "1 regra de horário" : `${rules} regras de horário`);
    return parts.length ? `Usada como ${parts.join(" e em ")}` : "Ainda não está em nenhuma TV";
  };

  return (
    <>
      <PageHeader
        title="Playlists"
        description="Roteiros que tocam em loop: blocos em ordem, e a cada volta o próximo item de cada bloco. Cada TV toca a playlist padrão ou a que a programação mandar."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus />
            Nova playlist
          </Button>
        }
      />

      {playlists.error && <ErrorState error={errorMessage(playlists.error)} onRetry={() => void playlists.refetch()} />}

      {playlists.isLoading ? (
        <div className="grid gap-3">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : (playlists.data ?? []).length === 0 ? (
        <EmptyState
          icon={ListVideo}
          title="Nenhuma playlist"
          description="Comece pelo roteiro pronto de 10 blocos e só preencha cada bloco, ou monte do zero."
          action={
            <Button onClick={() => setCreating(true)}>
              <Plus />
              Nova playlist
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-3">
          {playlists.data!.map((p) => {
            const playing = p.items.filter((i) => i.is_enabled && liveBlockContents(i).length > 0);
            const empty = p.items.filter((i) => i.is_enabled && liveBlockContents(i).length === 0).length;
            return (
              <li key={p.id} className="rounded-xl border border-border bg-surface p-4 transition-colors hover:border-input sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <Link to={`/playlists/${p.id}`} className="min-w-0 flex-1 rounded-sm">
                    <h2 className="truncate text-[16px] font-semibold">{p.name}</h2>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">
                      {playing.length === 0
                        ? p.items.length === 0
                          ? "Vazia"
                          : `${p.items.length} ${p.items.length === 1 ? "bloco" : "blocos"}, nenhum com conteúdo`
                        : `${playing.length} ${playing.length === 1 ? "bloco" : "blocos"}, ${formatDuration(roteiroDuration(p.items))} por volta`}
                      {playing.length > 0 && empty > 0 && <span className="text-accent">{`, ${empty} ${empty === 1 ? "vazio" : "vazios"}`}</span>}
                    </p>
                  </Link>
                  <div className="flex items-center gap-1">
                    <Button variant="secondary" size="sm" asChild>
                      <Link to={`/playlists/${p.id}`}>Editar</Link>
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Ações de ${p.name}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem onSelect={() => setRenaming(p)}>
                          <Pencil />
                          Renomear
                        </DropdownMenuItem>
                        <DropdownMenuItem destructive onSelect={() => setRemoving(p)}>
                          <Trash2 />
                          Excluir
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
                <PlaylistTimeline items={p.items.map((b) => ({ id: b.id, ...blockAsTimed(b) }))} className="mt-4" />
                <p className="mt-2.5 text-[12.5px] text-subtle-foreground">{usedBy(p.id)}</p>
              </li>
            );
          })}
        </ul>
      )}

      <NewPlaylistDialog open={creating} onOpenChange={setCreating} onCreated={(id) => navigate(`/playlists/${id}`)} />
      <PlaylistNameDialog open={Boolean(renaming)} onOpenChange={(o) => !o && setRenaming(null)} playlist={renaming} />
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Excluir a playlist “${removing?.name}”?`}
        description="Os conteúdos continuam na biblioteca. Regras de horário que usam esta playlist são apagadas, e TVs que a tinham como padrão ficam sem playlist padrão."
        confirmLabel="Excluir playlist"
        destructive
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </>
  );
}
