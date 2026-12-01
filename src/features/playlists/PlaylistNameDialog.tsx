import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { Playlist } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { useCurrentGym } from "../gym/GymProvider";
import { keys } from "../queries";

export function PlaylistNameDialog({
  open,
  onOpenChange,
  playlist,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  playlist?: Playlist | null;
  onSaved?: (id: string) => void;
}) {
  const gym = useCurrentGym();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");

  useEffect(() => {
    if (open) setName(playlist?.name ?? "");
  }, [open, playlist]);

  const save = useMutation({
    mutationFn: async () => {
      if (playlist) {
        const { error } = await supabase.from("playlists").update({ name: name.trim() }).eq("id", playlist.id);
        if (error) throw error;
        return playlist.id;
      }
      const { data, error } = await supabase.from("playlists").insert({ gym_id: gym.id, name: name.trim() }).select("id").single();
      if (error) throw error;
      return (data as { id: string }).id;
    },
    onSuccess: (id) => {
      toast.success(playlist ? "Playlist renomeada" : "Playlist criada");
      void queryClient.invalidateQueries({ queryKey: keys.playlists(gym.id) });
      void queryClient.invalidateQueries({ queryKey: keys.playlist(id) });
      onOpenChange(false);
      onSaved?.(id);
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{playlist ? "Renomear playlist" : "Nova playlist"}</DialogTitle>
          <DialogDescription>Use um nome que diga quando ou onde ela toca.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) save.mutate();
          }}
        >
          {save.error && <ErrorState error={errorMessage(save.error)} />}
          <Field label="Nome" htmlFor="playlist-name">
            <Input id="playlist-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ex.: Manhã, Fim de semana, Black Friday" autoFocus />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!name.trim()} loading={save.isPending}>
              {playlist ? "Salvar" : "Criar playlist"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
