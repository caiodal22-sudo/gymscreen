import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Playlist, Screen } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { useCurrentGym } from "../gym/GymProvider";
import { keys } from "../queries";

const ALLOWED = /[^A-HJ-NP-Z2-9]/g;

/** Seis caixas de código, como na TV. Aceita colar o código inteiro. */
function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const chars = value.padEnd(6, " ").slice(0, 6).split("");

  const sanitize = (raw: string) => raw.toUpperCase().replace(ALLOWED, "");

  const setAt = (index: number, raw: string) => {
    const clean = sanitize(raw).slice(-1); // digitação: vale o último caractere
    const next = value.padEnd(6, " ").split("");
    next[index] = clean || " ";
    onChange(next.join("").trimEnd());
    if (clean && index < 5) refs.current[index + 1]?.focus();
  };

  const paste = (text: string) => {
    const clean = sanitize(text).slice(0, 6);
    if (!clean) return;
    onChange(clean);
    refs.current[Math.min(clean.length, 5)]?.focus();
  };

  return (
    <div className="flex gap-2" role="group" aria-label="Código da TV">
      {chars.map((ch, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={ch.trim()}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="one-time-code"
          aria-label={`Caractere ${i + 1}`}
          onChange={(e) => setAt(i, e.target.value)}
          onPaste={(e) => {
            e.preventDefault();
            paste(e.clipboardData.getData("text"));
          }}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !ch.trim() && i > 0) refs.current[i - 1]?.focus();
          }}
          onFocus={(e) => e.target.select()}
          className="h-14 w-full min-w-0 rounded-lg border border-input bg-background text-center text-[28px] font-extrabold uppercase condensed focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring"
        />
      ))}
    </div>
  );
}

export function PairScreenDialog({
  open,
  onOpenChange,
  replacing,
  playlists,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  replacing: Screen | null;
  playlists: Playlist[];
}) {
  const gym = useCurrentGym();
  const queryClient = useQueryClient();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [playlistId, setPlaylistId] = useState<string>("");

  useEffect(() => {
    if (open) {
      setCode("");
      setName("");
      setLocation("");
      setPlaylistId(playlists[0]?.id ?? "");
    }
  }, [open, playlists]);

  const pair = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("pair_screen", {
        p_gym_id: gym.id,
        p_code: code,
        p_name: replacing ? replacing.name : name,
        p_location: location || null,
        p_default_playlist_id: playlistId || null,
        p_replace_screen_id: replacing?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(replacing ? "Aparelho trocado. A TV já está recebendo a programação." : "TV conectada. A programação começa em alguns segundos.");
      void queryClient.invalidateQueries({ queryKey: keys.screens(gym.id) });
      onOpenChange(false);
    },
  });

  const ready = code.length === 6 && (replacing || name.trim().length > 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{replacing ? `Trocar o aparelho da TV “${replacing.name}”` : "Adicionar TV"}</DialogTitle>
          <DialogDescription>
            Na TV, abra <strong className="text-foreground">{window.location.host}/player</strong> no navegador e digite abaixo o código que aparecer na tela.
            {replacing && " Nome, playlist e programação desta TV continuam iguais."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) pair.mutate();
          }}
        >
          {pair.error && <ErrorState error={errorMessage(pair.error)} />}
          <Field label="Código mostrado na TV">
            <CodeInput value={code} onChange={setCode} />
          </Field>
          {!replacing && (
            <>
              <Field label="Nome da TV" htmlFor="screen-name" hint="Como a equipe reconhece esta TV.">
                <Input id="screen-name" placeholder="Ex.: Musculação, Recepção" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
              </Field>
              <Field label="Local (opcional)" htmlFor="screen-location">
                <Input id="screen-location" placeholder="Ex.: Parede ao lado dos espelhos" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} />
              </Field>
              {playlists.length > 0 && (
                <Field label="Playlist padrão" htmlFor="screen-playlist" hint="Toca quando nenhuma regra de horário estiver valendo.">
                  <Select value={playlistId} onValueChange={setPlaylistId}>
                    <SelectTrigger id="screen-playlist">
                      <SelectValue />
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
              )}
            </>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!ready} loading={pair.isPending}>
              {replacing ? "Trocar aparelho" : "Conectar TV"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
