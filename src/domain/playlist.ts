/**
 * Regras de tempo de exibição de itens de playlist.
 * Compartilhado entre o painel (duração total, linha do tempo) e o player.
 */
import type { ContentType } from "./types";

export interface TimedContent {
  type: ContentType;
  duration_seconds: number;
  play_full: boolean;
  is_active?: boolean;
  starts_at: string | null;
  ends_at: string | null;
  media?: { duration_seconds: number | null } | null;
}

export interface TimedItem {
  duration_seconds: number | null;
  is_enabled?: boolean;
  content?: TimedContent | null;
}

/**
 * Duração planejada do item, em segundos.
 * Vídeos com "tocar até o fim" usam a duração do arquivo quando conhecida;
 * para YouTube "até o fim" a duração real só é conhecida na TV, então a
 * estimativa usa o tempo configurado.
 */
export function effectiveDuration(item: TimedItem): number {
  const content = item.content;
  if (!content) return item.duration_seconds ?? 0;
  if (content.play_full && content.type === "video" && content.media?.duration_seconds) {
    return Math.round(Number(content.media.duration_seconds));
  }
  return item.duration_seconds ?? content.duration_seconds;
}

/** Conteúdo vale agora? (ativo e dentro do período de validade) */
export function isContentLive(content: TimedContent, now: Date = new Date()): boolean {
  if (content.is_active === false) return false;
  const t = now.getTime();
  if (content.starts_at && new Date(content.starts_at).getTime() > t) return false;
  if (content.ends_at && new Date(content.ends_at).getTime() <= t) return false;
  return true;
}

export type ContentStatus = "live" | "scheduled" | "expired" | "inactive";

export function contentStatus(content: TimedContent, now: Date = new Date()): ContentStatus {
  if (content.is_active === false) return "inactive";
  const t = now.getTime();
  if (content.ends_at && new Date(content.ends_at).getTime() <= t) return "expired";
  if (content.starts_at && new Date(content.starts_at).getTime() > t) return "scheduled";
  return "live";
}

export function totalDuration(items: TimedItem[]): number {
  return items
    .filter((i) => i.is_enabled !== false && i.content)
    .reduce((sum, i) => sum + effectiveDuration(i), 0);
}
