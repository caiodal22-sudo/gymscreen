import type { Content, Gym, PlaylistItem } from "@/domain/types";
import { mediaPublicUrl } from "@/lib/media-url";
import type { Brand, PlayableItem } from "@/player/types";

/** Converte um conteúdo do painel no formato que o player toca (para prévias). */
export function contentToPlayable(content: Content, item?: Pick<PlaylistItem, "id" | "duration_seconds" | "playlist_id">): PlayableItem {
  const usesBackground = content.type === "announcement" || content.type === "promotion";
  const media = content.media ?? null;
  return {
    key: item?.id ?? content.id,
    contentId: content.id,
    playlistId: item?.playlist_id ?? null,
    type: content.type,
    title: content.title,
    data: content.data ?? {},
    durationSeconds: item?.duration_seconds ?? content.duration_seconds,
    playFull: content.play_full,
    startsAt: content.starts_at,
    endsAt: content.ends_at,
    media:
      media && !usesBackground
        ? {
            url: mediaPublicUrl(media.storage_path)!,
            kind: media.kind,
            width: media.width,
            height: media.height,
            durationSeconds: media.duration_seconds ? Number(media.duration_seconds) : null,
          }
        : null,
    backgroundUrl: usesBackground && media?.kind === "image" ? mediaPublicUrl(media.storage_path) : null,
  };
}

export function brandFromGym(gym: Gym, overlays = false): Brand {
  return {
    name: gym.name,
    color: gym.brand_color,
    logoUrl: mediaPublicUrl(gym.logo_path),
    showClock: overlays && gym.player_settings?.show_clock !== false,
    showLogo: overlays && gym.player_settings?.show_logo !== false,
    timezone: gym.timezone,
  };
}
