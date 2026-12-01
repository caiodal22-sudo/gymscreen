import type { ContentData, ContentType, PlayerSettings } from "@/domain/types";
import type { ScheduleRule } from "@/domain/schedule";

/** Formato devolvido por public.player_get_manifest (migration 0005). */
export interface ManifestMedia {
  id: string;
  kind: "image" | "video";
  path: string;
  thumbnail_path: string | null;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
}

export interface ManifestContent {
  id: string;
  type: ContentType;
  title: string;
  data: ContentData;
  duration_seconds: number;
  play_full: boolean;
  starts_at: string | null;
  ends_at: string | null;
  media: ManifestMedia | null;
}

export interface ManifestItem {
  id: string;
  position: number;
  duration_seconds: number | null;
  content: ManifestContent;
}

export interface ManifestPlaylist {
  id: string;
  name: string;
  items: ManifestItem[];
}

export interface Manifest {
  ok: true;
  version: number;
  generated_at: string;
  screen: { id: string; name: string; location: string | null; is_active: boolean; default_playlist_id: string | null };
  gym: {
    id: string;
    name: string;
    timezone: string;
    brand_color: string;
    logo_path: string | null;
    player_settings: PlayerSettings;
  };
  schedules: ScheduleRule[];
  playlists: ManifestPlaylist[];
}

/** Item pronto para o sequenciador (painel e TV usam o mesmo formato). */
export interface PlayableItem {
  key: string;
  contentId: string;
  playlistId: string | null;
  type: ContentType;
  title: string;
  data: ContentData;
  durationSeconds: number;
  playFull: boolean;
  startsAt: string | null;
  endsAt: string | null;
  media: {
    url: string;
    kind: "image" | "video";
    width: number | null;
    height: number | null;
    durationSeconds: number | null;
  } | null;
  /** URL de imagem de fundo opcional (comunicado/promoção) */
  backgroundUrl?: string | null;
}

export interface Brand {
  name: string;
  color: string;
  logoUrl: string | null;
  showClock: boolean;
  showLogo: boolean;
  timezone: string;
}
