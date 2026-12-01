import { liveBlockContents } from "@/domain/playlist";
import type { Content, Gym, PlaylistItem } from "@/domain/types";
import { mediaPublicUrl } from "@/lib/media-url";
import { handleCredit } from "@/player/runtime/manifest";
import type { Brand, PlayableBlock, PlayableItem } from "@/player/types";

type BlockRef = Pick<PlaylistItem, "id" | "duration_seconds" | "playlist_id"> & Partial<Pick<PlaylistItem, "source" | "source_handle">>;

/** Converte um conteúdo do painel no formato que o player toca (para prévias). */
export function contentToPlayable(content: Content, block?: BlockRef): PlayableItem {
  const usesBackground = content.type === "announcement" || content.type === "promotion";
  const media = content.media ?? null;
  const data = content.data ?? {};
  const blockKey = block?.id ?? content.id;
  return {
    key: `${blockKey}:${content.id}`,
    blockKey,
    contentId: content.id,
    playlistId: block?.playlist_id ?? null,
    type: content.type,
    title: content.title,
    data,
    durationSeconds: block?.duration_seconds ?? content.duration_seconds,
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
    credit:
      (typeof data.credit === "string" && data.credit.trim()) || (block?.source === "instagram" ? handleCredit(block.source_handle) : null),
  };
}

/** Bloco do painel no formato do sequenciador (prévia do roteiro). */
export function blockToPlayable(block: PlaylistItem, now = new Date()): PlayableBlock {
  return {
    key: block.id,
    playlistId: block.playlist_id,
    title: block.title,
    rotation: block.rotation,
    resume: block.resume,
    choices: liveBlockContents(block, now).map((c) => contentToPlayable(c as Content, block)),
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
