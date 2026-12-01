/**
 * Operações do roteiro (blocos e conteúdos de cada bloco).
 * Toda alteração salva na hora; as TVs recebem o aviso pelo Realtime.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import type { BlockSource, PlaylistItem } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { uploadMedia, validateFile } from "@/lib/media-upload";
import { supabase } from "@/lib/supabase";
import { youtubeWatchUrl } from "@/lib/youtube";
import { keys, PLAYLIST_ITEMS_SELECT } from "../queries";

export type BlockPatch = Partial<
  Pick<PlaylistItem, "title" | "purpose" | "source" | "source_handle" | "duration_seconds" | "rotation" | "resume" | "is_enabled">
>;

export function useRoteiroMutations(playlistId: string, gymId: string) {
  const queryClient = useQueryClient();

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: keys.playlist(playlistId) });
    void queryClient.invalidateQueries({ queryKey: keys.playlists(gymId) });
    void queryClient.invalidateQueries({ queryKey: keys.contents(gymId) });
    void queryClient.invalidateQueries({ queryKey: keys.media(gymId) });
  }, [queryClient, playlistId, gymId]);

  const onError = (e: unknown) => {
    toast.error(errorMessage(e));
    refresh();
  };

  const updateBlock = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: BlockPatch }) => {
      const { error } = await supabase.from("playlist_items").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError,
  });

  const createBlock = useMutation({
    mutationFn: async (input: { position: number; title: string; source: BlockSource; duration_seconds: number | null }) => {
      const { data, error } = await supabase
        .from("playlist_items")
        .insert({ gym_id: gymId, playlist_id: playlistId, ...input })
        .select(PLAYLIST_ITEMS_SELECT)
        .single();
      if (error) throw error;
      return data as unknown as PlaylistItem;
    },
    onSuccess: refresh,
    onError,
  });

  const deleteBlock = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("playlist_items").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError,
  });

  const reorderBlocks = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.rpc("reorder_playlist_items", { p_playlist_id: playlistId, p_item_ids: ids });
      if (error) throw error;
    },
    onSuccess: refresh,
    onError,
  });

  const updateLink = useMutation({
    mutationFn: async ({ id, is_enabled }: { id: string; is_enabled: boolean }) => {
      const { error } = await supabase.from("playlist_item_contents").update({ is_enabled }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError,
  });

  const removeLink = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("playlist_item_contents").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError,
  });

  const reorderLinks = useMutation({
    mutationFn: async ({ blockId, ids }: { blockId: string; ids: string[] }) => {
      const { error } = await supabase.rpc("reorder_block_contents", { p_item_id: blockId, p_link_ids: ids });
      if (error) throw error;
    },
    onSuccess: refresh,
    onError,
  });

  const addFromLibrary = useMutation({
    mutationFn: async ({ block, contentId }: { block: PlaylistItem; contentId: string }) => {
      const position = block.contents.length ? Math.max(...block.contents.map((c) => c.position)) + 1 : 0;
      const { error } = await supabase
        .from("playlist_item_contents")
        .insert({ gym_id: gymId, item_id: block.id, content_id: contentId, position });
      if (error) {
        if (error.code === "23505") throw new Error("Este conteúdo já está no bloco.");
        throw error;
      }
    },
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });

  const createInBlock = useMutation({
    mutationFn: async ({ blockId, content }: { blockId: string; content: Record<string, unknown> }) => {
      const { data, error } = await supabase.rpc("create_block_content", { p_item_id: blockId, p_content: content });
      if (error) throw error;
      return data as string;
    },
    onSuccess: refresh,
  });

  return { refresh, updateBlock, createBlock, deleteBlock, reorderBlocks, updateLink, removeLink, reorderLinks, addFromLibrary, createInBlock };
}

/** Título do vídeo pelo oEmbed público do YouTube (sem chave). Falha → null. */
export async function fetchYoutubeTitle(videoId: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(youtubeWatchUrl(videoId))}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { title?: unknown };
    return typeof json.title === "string" && json.title.trim() ? json.title.trim().slice(0, 160) : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export interface BlockUploadJob {
  id: string;
  name: string;
  progress: number;
  done?: boolean;
  error?: string;
}

export function titleFromFile(name: string): string {
  return name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 160) || "Arquivo";
}

/**
 * Envia arquivos e coloca cada um no bloco como conteúdo (foto ou vídeo),
 * com crédito e QR Code opcionais.
 */
export function useBlockUploader(gymId: string, onDone: () => void) {
  const [jobs, setJobs] = useState<BlockUploadJob[]>([]);

  const upload = useCallback(
    async (block: PlaylistItem, files: File[], extras: Record<string, string | undefined>) => {
      const batch = files.map((file) => ({ file, job: { id: `${file.name}-${file.size}-${Math.random()}`, name: file.name, progress: 0 } }));
      setJobs((prev) => [...batch.map((b) => b.job), ...prev.filter((j) => !j.done)]);
      const update = (id: string, patch: Partial<BlockUploadJob>) => setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...patch } : j)));
      const data = Object.fromEntries(Object.entries(extras).filter(([, v]) => v && v.trim()));

      for (const { file, job } of batch) {
        const problem = validateFile(file);
        if (problem) {
          update(job.id, { error: problem });
          continue;
        }
        try {
          const { media } = await uploadMedia(gymId, file, (p) => update(job.id, { progress: p }));
          const { error } = await supabase.rpc("create_block_content", {
            p_item_id: block.id,
            p_content: {
              type: media.kind,
              title: titleFromFile(file.name),
              media_id: media.id,
              data: media.kind === "video" ? { ...data, muted: true } : data,
              play_full: false,
            },
          });
          if (error) throw error;
          update(job.id, { progress: 1, done: true });
        } catch (e) {
          update(job.id, { error: errorMessage(e) });
        }
      }
      onDone();
      window.setTimeout(() => setJobs((prev) => prev.filter((j) => !j.done)), 4000);
    },
    [gymId, onDone],
  );

  return { jobs, upload, dismiss: (id: string) => setJobs((prev) => prev.filter((j) => j.id !== id)) };
}
