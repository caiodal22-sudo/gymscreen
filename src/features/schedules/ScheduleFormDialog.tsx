import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { WEEKDAY_LONG, WEEKDAY_SHORT } from "@/domain/schedule";
import type { Playlist, Schedule, Screen } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { useCurrentGym } from "../gym/GymProvider";
import { keys } from "../queries";

const ALL = "__all__";
const PRIORITIES = [
  { value: "0", label: "Normal" },
  { value: "10", label: "Alta: vence regras normais" },
  { value: "50", label: "Máxima: campanhas e eventos" },
];

export function ScheduleFormDialog({
  open,
  onOpenChange,
  schedule,
  playlists,
  screens,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schedule: Schedule | null;
  playlists: Playlist[];
  screens: Screen[];
}) {
  const gym = useCurrentGym();
  const queryClient = useQueryClient();
  const [playlistId, setPlaylistId] = useState("");
  const [screenId, setScreenId] = useState(ALL);
  const [days, setDays] = useState<string[]>([]);
  const [allDay, setAllDay] = useState(false);
  const [start, setStart] = useState("06:00");
  const [end, setEnd] = useState("12:00");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [priority, setPriority] = useState("0");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPlaylistId(schedule?.playlist_id ?? playlists[0]?.id ?? "");
    setScreenId(schedule?.screen_id ?? ALL);
    setDays((schedule?.days_of_week ?? [1, 2, 3, 4, 5]).map(String));
    const s = schedule?.start_time.slice(0, 5) ?? "06:00";
    const e = schedule?.end_time.slice(0, 5) ?? "12:00";
    setAllDay(s === "00:00" && (e === "24:00" || e === "00:00"));
    setStart(s);
    setEnd(e === "24:00" ? "00:00" : e);
    setStartsOn(schedule?.starts_on ?? "");
    setEndsOn(schedule?.ends_on ?? "");
    setPriority(String(schedule?.priority ?? 0));
    setName(schedule?.name ?? "");
  }, [open, schedule, playlists]);

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        playlist_id: playlistId,
        screen_id: screenId === ALL ? null : screenId,
        days_of_week: days.map(Number).sort(),
        start_time: allDay ? "00:00" : start,
        end_time: allDay ? "24:00" : end === "00:00" ? "24:00" : end,
        starts_on: startsOn || null,
        ends_on: endsOn || null,
        priority: Number(priority),
        name: name.trim() || null,
      };
      if (schedule) {
        const { error } = await supabase.from("schedules").update(payload).eq("id", schedule.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("schedules").insert({ ...payload, gym_id: gym.id });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(schedule ? "Regra salva" : "Regra criada. As TVs seguem a nova programação em segundos.");
      void queryClient.invalidateQueries({ queryKey: keys.schedules(gym.id) });
      onOpenChange(false);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const submit = () => {
    if (!playlistId) return setError("Escolha uma playlist.");
    if (days.length === 0) return setError("Escolha pelo menos um dia da semana.");
    if (!allDay && start === end) return setError("O horário de início e de fim não podem ser iguais.");
    if (startsOn && endsOn && endsOn < startsOn) return setError("A data final precisa ser depois da inicial.");
    save.mutate();
  };

  const overnight = !allDay && end !== "00:00" && end < start;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{schedule ? "Editar regra" : "Nova regra de horário"}</DialogTitle>
          <DialogDescription>Nos dias e horários escolhidos, a TV troca para esta playlist. Fora deles, volta para a padrão.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {error && <ErrorState error={error} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Playlist" htmlFor="rule-playlist">
              <Select value={playlistId} onValueChange={setPlaylistId}>
                <SelectTrigger id="rule-playlist">
                  <SelectValue placeholder="Escolha" />
                </SelectTrigger>
                <SelectContent>
                  {playlists.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Em quais TVs" htmlFor="rule-screen">
              <Select value={screenId} onValueChange={setScreenId}>
                <SelectTrigger id="rule-screen">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Todas as TVs</SelectItem>
                  {screens.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <Field label="Dias da semana">
            <ToggleGroup type="multiple" value={days} onValueChange={setDays} aria-label="Dias da semana">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <ToggleGroupItem key={d} value={String(d)} aria-label={WEEKDAY_LONG[d]}>
                  {WEEKDAY_SHORT[d]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <div className="flex flex-wrap gap-3 text-[12.5px]">
              {[
                { label: "Seg a Sex", value: ["1", "2", "3", "4", "5"] },
                { label: "Fim de semana", value: ["6", "0"] },
                { label: "Todos os dias", value: ["0", "1", "2", "3", "4", "5", "6"] },
              ].map((preset) => (
                <button key={preset.label} type="button" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline cursor-pointer" onClick={() => setDays(preset.value)}>
                  {preset.label}
                </button>
              ))}
            </div>
          </Field>

          <label className="flex items-center justify-between gap-3 text-[13.5px]">
            O dia inteiro
            <Switch checked={allDay} onCheckedChange={setAllDay} />
          </label>
          {!allDay && (
            <div className="grid grid-cols-2 gap-4">
              <Field label="Das" htmlFor="rule-start">
                <Input id="rule-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} required />
              </Field>
              <Field label="Até" htmlFor="rule-end" hint={overnight ? "Termina no dia seguinte." : undefined}>
                <Input id="rule-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} required />
              </Field>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <Field label="A partir de (opcional)" htmlFor="rule-from">
              <Input id="rule-from" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
            </Field>
            <Field label="Até (opcional)" htmlFor="rule-to">
              <Input id="rule-to" type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Prioridade" htmlFor="rule-priority" hint="Se duas regras valerem ao mesmo tempo, vence a de maior prioridade.">
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger id="rule-priority">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITIES.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Nome da regra (opcional)" htmlFor="rule-name">
              <Input id="rule-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ex.: Pico da manhã" />
            </Field>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={save.isPending}>
              {schedule ? "Salvar regra" : "Criar regra"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
