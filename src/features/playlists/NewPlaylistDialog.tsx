import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { BLOCK_SOURCES, DEFAULT_BLOCK_SECONDS, ROTEIRO_MODELO } from "@/domain/blocks";
import { errorMessage } from "@/lib/errors";
import { formatDuration } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useCurrentGym } from "../gym/GymProvider";
import { keys } from "../queries";

type Mode = "template" | "blank";

/** Nova playlist: a partir do roteiro pronto (recomendado) ou em branco. */
export function NewPlaylistDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const gym = useCurrentGym();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("template");
  const [name, setName] = useState("");
  const [seconds, setSeconds] = useState(String(DEFAULT_BLOCK_SECONDS));
  const [picked, setPicked] = useState<boolean[]>(() => ROTEIRO_MODELO.map(() => true));

  useEffect(() => {
    if (!open) return;
    setMode("template");
    setName("Roteiro principal");
    setSeconds(String(DEFAULT_BLOCK_SECONDS));
    setPicked(ROTEIRO_MODELO.map(() => true));
  }, [open]);

  const n = Math.round(Number(seconds));
  const secondsValid = Number.isFinite(n) && n >= 3 && n <= 7200;
  const chosen = ROTEIRO_MODELO.filter((_, i) => picked[i]);

  const create = useMutation({
    mutationFn: async () => {
      if (mode === "blank") {
        const { data, error } = await supabase.from("playlists").insert({ gym_id: gym.id, name: name.trim() }).select("id").single();
        if (error) throw error;
        return (data as { id: string }).id;
      }
      const { data, error } = await supabase.rpc("create_playlist_with_blocks", {
        p_gym_id: gym.id,
        p_name: name.trim(),
        p_blocks: chosen.map((b) => ({ ...b, duration_seconds: n })),
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: (id) => {
      toast.success(mode === "template" ? "Roteiro criado. Agora é só preencher cada bloco." : "Playlist criada");
      void queryClient.invalidateQueries({ queryKey: keys.playlists(gym.id) });
      onOpenChange(false);
      onCreated(id);
    },
  });

  const canSubmit = name.trim().length > 0 && (mode === "blank" || (secondsValid && chosen.length > 0));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92dvh] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle>Nova playlist</DialogTitle>
          <DialogDescription>O roteiro pronto já vem com os blocos de uma grade de academia. Você renomeia, reordena e preenche.</DialogDescription>
        </DialogHeader>

        <form
          id="new-playlist"
          className="grid min-h-0 gap-4 overflow-y-auto"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) create.mutate();
          }}
        >
          {create.error && <ErrorState error={errorMessage(create.error)} />}

          <div role="radiogroup" aria-label="Como começar" className="grid gap-2 sm:grid-cols-2">
            {(
              [
                ["template", "Roteiro pronto", `${ROTEIRO_MODELO.length} blocos: motivação, parceiros, unidades, comunicados e alunos.`],
                ["blank", "Em branco", "Você cria os blocos do zero."],
              ] as const
            ).map(([value, label, hint]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={mode === value}
                onClick={() => setMode(value)}
                className={cn(
                  "cursor-pointer rounded-lg border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                  mode === value ? "border-accent bg-accent/10" : "border-border hover:border-foreground/60",
                )}
              >
                <span className="block text-[14px] font-semibold">{label}</span>
                <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{hint}</span>
              </button>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <Field label="Nome" htmlFor="new-playlist-name">
              <Input id="new-playlist-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
            </Field>
            {mode === "template" && (
              <Field label="Segundos por bloco" htmlFor="new-playlist-seconds" error={secondsValid ? undefined : "Entre 3 e 7200."}>
                <Input
                  id="new-playlist-seconds"
                  value={seconds}
                  onChange={(e) => setSeconds(e.target.value.replace(/\D/g, ""))}
                  inputMode="numeric"
                  className="w-28 tabular"
                />
              </Field>
            )}
          </div>

          {mode === "template" && (
            <fieldset className="grid gap-1">
              <legend className="mb-1.5 flex w-full items-baseline justify-between gap-3 text-[13px] font-medium">
                <span>Blocos</span>
                <span className="font-normal text-muted-foreground">
                  {chosen.length} de {ROTEIRO_MODELO.length}
                  {secondsValid && chosen.length > 0 ? `, ${formatDuration(chosen.length * n)} por volta` : ""}
                </span>
              </legend>
              <ol className="divide-y divide-border rounded-lg border border-border">
                {ROTEIRO_MODELO.map((b, i) => (
                  <li key={`${b.title}-${i}`}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5">
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-[var(--color-accent)]"
                        checked={picked[i]}
                        onChange={(e) => setPicked((prev) => prev.map((v, j) => (j === i ? e.target.checked : v)))}
                      />
                      <span className="w-5 shrink-0 text-[13px] font-bold text-subtle-foreground tabular">{String(i + 1).padStart(2, "0")}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium">{b.title}</span>
                        <span className="block truncate text-[12px] text-muted-foreground">
                          {BLOCK_SOURCES[b.source].label} · {b.purpose}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ol>
            </fieldset>
          )}
        </form>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="new-playlist" disabled={!canSubmit} loading={create.isPending}>
            {mode === "template" ? "Criar roteiro" : "Criar playlist"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
