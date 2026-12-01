import { isContentLive } from "@/domain/playlist";
import { mediaPublicUrl } from "@/lib/media-url";
import type { Brand, Manifest, ManifestContent, ManifestItem, ManifestPlaylist, PlayableBlock, PlayableItem } from "../types";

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

/** "@perfil" normalizado para exibir como crédito. */
export function handleCredit(handle: string | null | undefined): string | null {
  const h = handle?.trim().replace(/^@/, "");
  return h ? `@${h}` : null;
}

export function manifestContentToPlayable(
  c: ManifestContent,
  block: Pick<ManifestItem, "id" | "duration_seconds" | "source" | "source_handle">,
  playlistId: string,
): PlayableItem {
  const usesBackground = c.type === "announcement" || c.type === "promotion";
  const data = c.data ?? {};
  return {
    key: `${block.id}:${c.id}`,
    blockKey: block.id,
    contentId: c.id,
    playlistId,
    type: c.type,
    title: c.title,
    data,
    durationSeconds: block.duration_seconds ?? c.duration_seconds,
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
    credit: (typeof data.credit === "string" && data.credit.trim()) || (block.source === "instagram" ? handleCredit(block.source_handle) : null),
  };
}

/** Conteúdos de um item do manifesto (manifestos antigos só têm "content"). */
function itemContents(i: ManifestItem): ManifestContent[] {
  if (Array.isArray(i.contents)) return i.contents;
  return i.content ? [i.content] : [];
}

/** Blocos da playlist prontos para tocar (sem os conteúdos vencidos). */
export function playlistBlocks(playlist: ManifestPlaylist | undefined, now = new Date()): PlayableBlock[] {
  if (!playlist) return [];
  return playlist.items
    .map((i) => ({
      key: i.id,
      playlistId: playlist.id,
      title: i.title ?? null,
      rotation: i.rotation ?? "sequential",
      resume: i.resume ?? false,
      choices: itemContents(i)
        .filter((c) => isContentLive(c, now))
        .map((c) => manifestContentToPlayable(c, i, playlist.id)),
    }))
    .filter((b) => b.choices.length > 0);
}

/** Todas as URLs de mídia do manifesto (para baixar e manter em cache). */
export function manifestMediaUrls(m: Manifest): string[] {
  const urls = new Set<string>();
  for (const p of m.playlists) {
    for (const i of p.items) {
      for (const c of itemContents(i)) {
        const url = mediaPublicUrl(c.media?.path);
        if (url) urls.add(url);
      }
    }
  }
  const logo = mediaPublicUrl(m.gym.logo_path);
  if (logo) urls.add(logo);
  return [...urls];
}
