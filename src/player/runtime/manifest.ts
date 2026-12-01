import { isContentLive } from "@/domain/playlist";
import { mediaPublicUrl } from "@/lib/media-url";
import type { Brand, Manifest, ManifestPlaylist, PlayableItem } from "../types";

const KEY = "gymscreen.manifest";

export function loadCachedManifest(): Manifest | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Manifest) : null;
  } catch {
    return null;
  }
}

export function saveManifest(m: Manifest) {
  try {
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch {
    /* cota cheia: segue só em memória */
  }
}

export function brandFromManifest(m: Manifest): Brand {
  return {
    name: m.gym.name,
    color: m.gym.brand_color,
    logoUrl: mediaPublicUrl(m.gym.logo_path),
    showClock: m.gym.player_settings?.show_clock !== false,
    showLogo: m.gym.player_settings?.show_logo !== false,
    timezone: m.gym.timezone,
  };
}

export function playlistItems(playlist: ManifestPlaylist | undefined, now = new Date()): PlayableItem[] {
  if (!playlist) return [];
  return playlist.items
    .filter((i) => isContentLive(i.content, now))
    .map((i) => {
      const c = i.content;
      const usesBackground = c.type === "announcement" || c.type === "promotion";
      return {
        key: i.id,
        contentId: c.id,
        playlistId: playlist.id,
        type: c.type,
        title: c.title,
        data: c.data ?? {},
        durationSeconds: i.duration_seconds ?? c.duration_seconds,
        playFull: c.play_full,
        startsAt: c.starts_at,
        endsAt: c.ends_at,
        media:
          c.media && !usesBackground
            ? {
                url: mediaPublicUrl(c.media.path)!,
                kind: c.media.kind,
                width: c.media.width,
                height: c.media.height,
                durationSeconds: c.media.duration_seconds,
              }
            : null,
        backgroundUrl: usesBackground && c.media?.kind === "image" ? mediaPublicUrl(c.media.path) : null,
      };
    });
}

/** Todas as URLs de mídia do manifesto (para baixar e manter em cache). */
export function manifestMediaUrls(m: Manifest): string[] {
  const urls = new Set<string>();
  for (const p of m.playlists) {
    for (const i of p.items) {
      const url = mediaPublicUrl(i.content.media?.path);
      if (url) urls.add(url);
    }
  }
  const logo = mediaPublicUrl(m.gym.logo_path);
  if (logo) urls.add(logo);
  return [...urls];
}
