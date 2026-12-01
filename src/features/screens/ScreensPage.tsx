import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Crosshair, MoreHorizontal, Pencil, Plus, RefreshCw, Replace, Trash2, Tv } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ContentTypeLabel } from "@/components/ContentTypeIcon";
import { EmptyState, ErrorState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { isOnline, StatusDot } from "@/components/StatusDot";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import type { Screen } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { formatRelative } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { useCurrentGym } from "../gym/GymProvider";
import { keys, usePlaylists, useScreens } from "../queries";
import { EditScreenDialog } from "./EditScreenDialog";
import { PairScreenDialog } from "./PairScreenDialog";

export function ScreensPage() {
  const gym = useCurrentGym();
  const screens = useScreens(gym.id, { live: true });
  const playlists = usePlaylists(gym.id);
  const queryClient = useQueryClient();
  const [pairOpen, setPairOpen] = useState(false);
  const [replacing, setReplacing] = useState<Screen | null>(null);
  const [editing, setEditing] = useState<Screen | null>(null);
  const [removing, setRemoving] = useState<Screen | null>(null);
  const isAdmin = gym.can("admin");

  const command = useMutation({
    mutationFn: async ({ screen, cmd }: { screen: Screen; cmd: "reload" | "identify" }) => {
      const { error } = await supabase.rpc("send_screen_command", { p_screen_id: screen.id, p_command: cmd });
      if (error) throw error;
      return cmd;
    },
    onSuccess: (cmd) =>
      toast.success(cmd === "identify" ? "A TV vai mostrar o nome por 15 segundos" : "Recarregando o player da TV"),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: async (screen: Screen) => {
      const { error } = await supabase.from("screens").delete().eq("id", screen.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("TV removida");
      setRemoving(null);
      void queryClient.invalidateQueries({ queryKey: keys.screens(gym.id) });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const list = screens.data ?? [];
  const atLimit = list.length >= gym.max_screens;
  const online = list.filter((s) => isOnline(s.last_seen_at)).length;
  const playlistName = (id: string | null) => playlists.data?.find((p) => p.id === id)?.name ?? "Nenhuma";

  return (
    <>
      <PageHeader
        title="Televisores"
        description={
          screens.data
            ? `${online} de ${list.length} ${list.length === 1 ? "TV online" : "TVs online"} agora. Seu plano permite até ${gym.max_screens}${atLimit ? ": limite atingido. Remova uma TV ou fale com o suporte para ampliar." : "."}`
            : "TVs conectadas à sua academia."
        }
        actions={
          isAdmin && (
            <Button onClick={() => setPairOpen(true)} disabled={atLimit} title={atLimit ? "Limite de TVs do plano atingido" : undefined}>
              <Plus />
              Adicionar TV
            </Button>
          )
        }
      />

      {screens.error && <ErrorState error={errorMessage(screens.error)} onRetry={() => void screens.refetch()} />}

      {screens.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-56" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={Tv}
          title="Nenhuma TV conectada ainda"
          description={
            <>
              Na TV, abra o navegador em <strong className="text-foreground">{window.location.host}/player</strong>. Vai aparecer um código de 6 letras — é só digitar aqui em “Adicionar TV”.
            </>
          }
          action={
            isAdmin && (
              <Button onClick={() => setPairOpen(true)}>
                <Plus />
                Adicionar TV
              </Button>
            )
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((screen) => {
            const on = isOnline(screen.last_seen_at);
            const st = screen.player_status ?? {};
            return (
              <li key={screen.id} className="flex flex-col rounded-xl border border-border bg-surface">
                {/* "Tela" com o que está passando agora */}
                <div className="m-3 mb-0 flex aspect-video flex-col justify-between rounded-lg border border-border bg-background p-4">
                  <div className="flex items-center gap-2 text-[12.5px]">
                    <StatusDot online={on} />
                    <span className={on ? "text-foreground" : "text-muted-foreground"}>
                      {on ? "Online" : screen.last_seen_at ? `Offline, visto ${formatRelative(screen.last_seen_at)}` : "Aguardando o primeiro sinal"}
                    </span>
                    {on && st.offline === false && st.cached_items !== undefined && (
                      <span className="ml-auto text-subtle-foreground tabular">{st.cached_items} em cache</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    {!screen.is_active ? (
                      <p className="text-[15px] font-semibold text-muted-foreground">Pausada</p>
                    ) : on && st.content_title ? (
                      <>
                        <p className="text-[12px] text-subtle-foreground">Passando agora</p>
                        <p className="truncate text-[17px] font-semibold semi-condensed">{st.content_title}</p>
                        <div className="mt-1 flex items-center gap-3">
                          {st.content_type && <ContentTypeLabel type={st.content_type} />}
                          {st.playlist_name && <span className="truncate text-[12.5px] text-muted-foreground">{st.playlist_name}</span>}
                        </div>
                      </>
                    ) : (
                      <p className="text-[13px] text-muted-foreground">{on ? "Carregando programação…" : "Sem sinal"}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-start justify-between gap-2 p-4">
                  <div className="min-w-0">
                    <h2 className="truncate text-[15px] font-semibold">{screen.name}</h2>
                    {screen.location && <p className="truncate text-[13px] text-muted-foreground">{screen.location}</p>}
                    <p className="truncate text-[13px] text-muted-foreground">
                      Playlist padrão: <span className="text-foreground">{playlistName(screen.default_playlist_id)}</span>
                    </p>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Ações da TV ${screen.name}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <DropdownMenuItem onSelect={() => command.mutate({ screen, cmd: "identify" })}>
                        <Crosshair />
                        Identificar na TV
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => command.mutate({ screen, cmd: "reload" })}>
                        <RefreshCw />
                        Recarregar player
                      </DropdownMenuItem>
                      {isAdmin && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={() => setEditing(screen)}>
                            <Pencil />
                            Editar
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setReplacing(screen)}>
                            <Replace />
                            Trocar aparelho
                          </DropdownMenuItem>
                          <DropdownMenuItem destructive onSelect={() => setRemoving(screen)}>
                            <Trash2 />
                            Remover
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                {(st.resolution || st.app_version) && (
                  <p className="border-t border-border px-4 py-2.5 text-[12px] text-subtle-foreground tabular">
                    {[st.resolution, st.app_version && `player ${st.app_version}`].filter(Boolean).join(", ")}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <PairScreenDialog
        open={pairOpen || Boolean(replacing)}
        onOpenChange={(o) => {
          if (!o) {
            setPairOpen(false);
            setReplacing(null);
          }
        }}
        replacing={replacing}
        playlists={playlists.data ?? []}
      />
      {editing && (
        <EditScreenDialog screen={editing} playlists={playlists.data ?? []} onClose={() => setEditing(null)} />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remover a TV “${removing?.name}”?`}
        description="O aparelho volta para a tela de código e para de exibir a programação. As regras de horário só desta TV também são apagadas."
        confirmLabel="Remover TV"
        destructive
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </>
  );
}
