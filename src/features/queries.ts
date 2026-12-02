/**
 * Consultas compartilhadas entre páginas. Chaves sempre começam pelo recurso
 * e terminam no gymId, para invalidar por academia.
 */
import { useQuery } from "@tanstack/react-query";
import type {
  Content,
  DashboardStats,
  GymIntegration,
  MediaAsset,
  Playlist,
  PlaylistItem,
  Schedule,
  Screen,
} from "@/domain/types";
import { supabase } from "@/lib/supabase";

export const keys = {
  screens: (gymId: string) => ["screens", gymId] as const,
  contents: (gymId: string) => ["contents", gymId] as const,
  media: (gymId: string) => ["media", gymId] as const,
  playlists: (gymId: string) => ["playlists", gymId] as const,
  playlist: (id: string) => ["playlist", id] as const,
  schedules: (gymId: string) => ["schedules", gymId] as const,
  stats: (gymId: string) => ["stats", gymId] as const,
  members: (gymId: string) => ["members", gymId] as const,
  invites: (gymId: string) => ["invites", gymId] as const,
};

function unwrap<T>(res: { data: unknown; error: unknown }): T {
  if (res.error) throw res.error;
  return res.data as T;
}

export function useScreens(gymId: string, options: { live?: boolean } = {}) {
  return useQuery({
    queryKey: keys.screens(gymId),
    queryFn: async () =>
      unwrap<Screen[]>(await supabase.from("screens").select("*").eq("gym_id", gymId).order("created_at")),
    refetchInterval: options.live ? 15_000 : false,
  });
}

export function useContents(gymId: string) {
  return useQuery({
    queryKey: keys.contents(gymId),
    queryFn: async () =>
      unwrap<(Content & { usage: { count: number }[] })[]>(
        await supabase
          .from("contents")
          .select("*, media:media_assets(*), usage:playlist_item_contents(count)")
          .eq("gym_id", gymId)
          .order("created_at", { ascending: false }),
      ),
  });
}

export function useMedia(gymId: string) {
  return useQuery({
    queryKey: keys.media(gymId),
    queryFn: async () =>
      unwrap<(MediaAsset & { usage: { count: number }[] })[]>(
        await supabase
          .from("media_assets")
          .select("*, usage:contents(count)")
          .eq("gym_id", gymId)
          .order("created_at", { ascending: false }),
      ),
  });
}

export const BLOCK_CONTENTS_SELECT =
  "id, gym_id, item_id, content_id, position, is_enabled, created_at, content:contents(*, media:media_assets(*))";

/** Blocos do roteiro com seus conteúdos. */
export const PLAYLIST_ITEMS_SELECT = `id, gym_id, playlist_id, position, duration_seconds, is_enabled, created_at, title, purpose, source, source_handle, rotation, resume, contents:playlist_item_contents(${BLOCK_CONTENTS_SELECT}), feeds:block_feeds(*)`;

export type PlaylistWithItems = Playlist & { items: PlaylistItem[] };

/** Ordem estável: blocos pela posição e conteúdos de cada bloco pela posição. */
export function sortBlocks(items: PlaylistItem[]): PlaylistItem[] {
  items.sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
  for (const block of items) {
    block.contents = [...(block.contents ?? [])].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
  }
  return items;
}

export function usePlaylists(gymId: string) {
  return useQuery({
    queryKey: keys.playlists(gymId),
    queryFn: async () => {
      const rows = unwrap<PlaylistWithItems[]>(
        await supabase
          .from("playlists")
          .select(`*, items:playlist_items(${PLAYLIST_ITEMS_SELECT})`)
          .eq("gym_id", gymId)
          .order("created_at"),
      );
      for (const p of rows) sortBlocks(p.items);
      return rows;
    },
  });
}

export function usePlaylist(id: string) {
  return useQuery({
    queryKey: keys.playlist(id),
    queryFn: async () => {
      const row = unwrap<PlaylistWithItems | null>(
        await supabase.from("playlists").select(`*, items:playlist_items(${PLAYLIST_ITEMS_SELECT})`).eq("id", id).maybeSingle(),
      );
      if (row) sortBlocks(row.items);
      return row;
    },
  });
}

export function useSchedules(gymId: string) {
  return useQuery({
    queryKey: keys.schedules(gymId),
    queryFn: async () =>
      unwrap<Schedule[]>(
        await supabase
          .from("schedules")
          .select("*")
          .eq("gym_id", gymId)
          .order("priority", { ascending: false })
          .order("created_at", { ascending: false }),
      ),
  });
}

export function useDashboardStats(gymId: string) {
  return useQuery({
    queryKey: keys.stats(gymId),
    queryFn: async () => unwrap<DashboardStats>(await supabase.rpc("gym_dashboard_stats", { p_gym_id: gymId, p_days: 7 })),
    refetchInterval: 60_000,
  });
}

export function usageCount(row: { usage?: { count: number }[] }): number {
  return row.usage?.[0]?.count ?? 0;
}

export function useInstagramIntegration(gymId: string) {
  return useQuery({
    queryKey: ["integration", gymId, "instagram"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("gym_integrations")
        .select("*")
        .eq("gym_id", gymId)
        .eq("provider", "instagram")
        .maybeSingle();
      if (error) throw error;
      return (data as GymIntegration | null) ?? null;
    },
  });
}

/** O servidor tem o app da Meta configurado? */
export function useInstagramAvailability() {
  return useQuery({
    queryKey: ["integration", "instagram", "status"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("instagram-auth", { body: { action: "status" } });
      if (error) return { configured: false, reachable: false, redirect_uri: null as string | null };
      const d = data as { configured: boolean; redirect_uri: string };
      return { configured: d.configured, reachable: true, redirect_uri: d.redirect_uri };
    },
  });
}
