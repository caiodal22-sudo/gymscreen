import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/components/EmptyState";
import { PageHeader, Section } from "@/components/PageHeader";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { addDays, describeDays, describeWindow, WEEKDAY_SHORT, weekdayOf, zonedMoment } from "@/domain/schedule";
import type { Schedule } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { useCurrentGym } from "../gym/GymProvider";
import { keys, usePlaylists, useSchedules, useScreens } from "../queries";
import { DayTimeline, toneFor } from "./DayTimeline";
import { ScheduleFormDialog } from "./ScheduleFormDialog";

function period(s: Schedule): string | null {
  if (s.starts_on && s.ends_on) return `de ${formatDate(s.starts_on + "T12:00:00")} a ${formatDate(s.ends_on + "T12:00:00")}`;
  if (s.starts_on) return `a partir de ${formatDate(s.starts_on + "T12:00:00")}`;
  if (s.ends_on) return `até ${formatDate(s.ends_on + "T12:00:00")}`;
  return null;
}

export function SchedulesPage() {
  const gym = useCurrentGym();
  const schedules = useSchedules(gym.id);
  const playlists = usePlaylists(gym.id);
  const screens = useScreens(gym.id);
  const queryClient = useQueryClient();
  const isAdmin = gym.can("admin");
  const today = zonedMoment(new Date(), gym.timezone);
  const [dateKey, setDateKey] = useState(today.dateKey);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Schedule | null>(null);
  const [removing, setRemoving] = useState<Schedule | null>(null);

  const playlistNames = useMemo(() => new Map((playlists.data ?? []).map((p) => [p.id, p.name])), [playlists.data]);
  const playlistOrder = useMemo(() => (playlists.data ?? []).map((p) => p.id), [playlists.data]);
  const screenNames = useMemo(() => new Map((screens.data ?? []).map((s) => [s.id, s.name])), [screens.data]);

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: keys.schedules(gym.id) });

  const toggle = useMutation({
    mutationFn: async (s: Schedule) => {
      const { error } = await supabase.from("schedules").update({ is_active: !s.is_active }).eq("id", s.id);
      if (error) throw error;
    },
    onSuccess: invalidate,
    onError: (e) => toast.error(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: async (s: Schedule) => {
      const { error } = await supabase.from("schedules").delete().eq("id", s.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Regra excluída");
      setRemoving(null);
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const days = Array.from({ length: 7 }, (_, i) => addDays(today.dateKey, i));
  const rules = schedules.data ?? [];
  const loading = schedules.isLoading || playlists.isLoading || screens.isLoading;

  return (
    <>
      <PageHeader
        title="Programação"
        description="Regras que trocam a playlist das TVs por dia e horário. Fora das regras, cada TV toca a sua playlist padrão."
        actions={
          isAdmin && (
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              disabled={(playlists.data ?? []).length === 0}
            >
              <Plus />
              Nova regra
            </Button>
          )
        }
      />

      {(schedules.error || playlists.error || screens.error) && (
        <ErrorState error={errorMessage(schedules.error ?? playlists.error ?? screens.error)} />
      )}

      <Section
        title="Linha do tempo"
        description={`Horário de ${gym.timezone.replace("America/", "").replace("_", " ")}. As faixas listradas são a playlist padrão da TV.`}
        className="mb-6"
      >
        <ToggleGroup type="single" value={dateKey} onValueChange={(v) => v && setDateKey(v)} className="mb-5" aria-label="Dia">
          {days.map((d, i) => (
            <ToggleGroupItem key={d} value={d}>
              {i === 0 ? "Hoje" : i === 1 ? "Amanhã" : `${WEEKDAY_SHORT[weekdayOf(d)]} ${d.slice(8)}`}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>

        {loading ? (
          <Skeleton className="h-24" />
        ) : (screens.data ?? []).length === 0 ? (
          <p className="text-[13.5px] text-muted-foreground">Conecte uma TV para ver a linha do tempo de cada tela.</p>
        ) : (
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-5">
            {screens.data!.map((s) => (
              <li key={s.id} className="min-w-0">
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <span className="truncate text-[13.5px] font-medium">{s.name}</span>
                  <span className="truncate text-[12.5px] text-muted-foreground">
                    Padrão: {s.default_playlist_id ? playlistNames.get(s.default_playlist_id) : "nenhuma"}
                  </span>
                </div>
                <DayTimeline
                  rules={rules}
                  screenId={s.id}
                  defaultPlaylistId={s.default_playlist_id}
                  dateKey={dateKey}
                  playlistNames={playlistNames}
                  playlistOrder={playlistOrder}
                  nowMinutes={dateKey === today.dateKey ? today.minutes : null}
                />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <h2 className="mb-3 text-[17px] font-semibold">Regras</h2>
      {loading ? (
        <Skeleton className="h-32" />
      ) : rules.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="Nenhuma regra de horário"
          description="Sem regras, cada TV toca a playlist padrão o dia todo. Crie regras para, por exemplo, mostrar aulas de manhã e promoções à noite."
          action={
            isAdmin &&
            (playlists.data ?? []).length > 0 && (
              <Button onClick={() => setFormOpen(true)}>
                <Plus />
                Nova regra
              </Button>
            )
          }
        />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {rules.map((r) => {
            const extra = period(r);
            return (
              <li key={r.id} className="flex items-center gap-3 px-4 py-3.5">
                <span className="h-9 w-1.5 shrink-0 rounded-full" style={{ background: toneFor(r.playlist_id, playlistOrder) }} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium">
                    {playlistNames.get(r.playlist_id) ?? "Playlist"}
                    {r.name && <span className="font-normal text-muted-foreground"> ({r.name})</span>}
                  </p>
                  <p className="truncate text-[12.5px] text-muted-foreground">
                    {[
                      r.screen_id ? `Só na TV ${screenNames.get(r.screen_id) ?? ""}` : "Todas as TVs",
                      describeDays(r.days_of_week).toLowerCase(),
                      describeWindow(r.start_time, r.end_time).toLowerCase(),
                      extra,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                </div>
                {r.priority > 0 && (
                  <Badge variant="warning" className="hidden shrink-0 sm:inline-flex">
                    {r.priority >= 50 ? "Prioridade máxima" : "Prioridade alta"}
                  </Badge>
                )}
                {isAdmin ? (
                  <>
                    <Switch checked={r.is_active} onCheckedChange={() => toggle.mutate(r)} aria-label={r.is_active ? "Desativar regra" : "Ativar regra"} />
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label="Ações da regra">
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem
                          onSelect={() => {
                            setEditing(r);
                            setFormOpen(true);
                          }}
                        >
                          <Pencil />
                          Editar
                        </DropdownMenuItem>
                        <DropdownMenuItem destructive onSelect={() => setRemoving(r)}>
                          <Trash2 />
                          Excluir
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                ) : (
                  !r.is_active && <Badge variant="muted">Desativada</Badge>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!isAdmin && <p className="mt-3 text-[12.5px] text-subtle-foreground">Só administradores alteram a programação.</p>}

      <ScheduleFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        schedule={editing}
        playlists={playlists.data ?? []}
        screens={screens.data ?? []}
      />
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Excluir esta regra?"
        description="As TVs voltam a seguir as outras regras ou a playlist padrão."
        confirmLabel="Excluir regra"
        destructive
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </>
  );
}
