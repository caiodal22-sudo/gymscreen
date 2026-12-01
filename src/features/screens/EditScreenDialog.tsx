import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { Playlist, Screen } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { keys } from "../queries";

const NONE = "__none__";

export function EditScreenDialog({ screen, playlists, onClose }: { screen: Screen; playlists: Playlist[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(screen.name);
  const [location, setLocation] = useState(screen.location ?? "");
  const [playlistId, setPlaylistId] = useState(screen.default_playlist_id ?? NONE);
  const [active, setActive] = useState(screen.is_active);

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("screens")
        .update({
          name: name.trim(),
          location: location.trim() || null,
          default_playlist_id: playlistId === NONE ? null : playlistId,
          is_active: active,
        })
        .eq("id", screen.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("TV atualizada");
      void queryClient.invalidateQueries({ queryKey: keys.screens(screen.gym_id) });
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar TV</DialogTitle>
          <DialogDescription>As mudanças chegam à TV em poucos segundos.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) save.mutate();
          }}
        >
          {save.error && <ErrorState error={errorMessage(save.error)} />}
          <Field label="Nome da TV" htmlFor="edit-name">
            <Input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </Field>
          <Field label="Local" htmlFor="edit-location">
            <Input id="edit-location" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Playlist padrão" htmlFor="edit-playlist" hint="Toca quando nenhuma regra de horário estiver valendo.">
            <Select value={playlistId} onValueChange={setPlaylistId}>
              <SelectTrigger id="edit-playlist">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Nenhuma (mostra a marca e o relógio)</SelectItem>
                {playlists.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <label className="flex items-center justify-between gap-4 rounded-lg border border-border px-3.5 py-3">
            <span>
              <span className="block text-[13.5px] font-medium">Exibir programação</span>
              <span className="block text-[12.5px] text-muted-foreground">Desligado, a TV mostra só a marca e o relógio.</span>
            </span>
            <Switch checked={active} onCheckedChange={setActive} />
          </label>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={save.isPending}>
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
