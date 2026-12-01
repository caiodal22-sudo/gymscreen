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

/** Bloco do roteiro, no formato que o painel recebe do banco. */
export interface TimedBlock {
  duration_seconds: number | null;
  is_enabled?: boolean;
  contents?: { is_enabled?: boolean; content?: TimedContent | null }[];
}

/** Conteúdos do bloco que podem ir ao ar agora, na ordem do bloco. */
export function liveBlockContents<C extends TimedContent>(
  block: { contents?: { is_enabled?: boolean; content?: C | null }[] },
  now: Date = new Date(),
): C[] {
  return (block.contents ?? [])
    .filter((l) => l.is_enabled !== false && l.content && isContentLive(l.content, now))
    .map((l) => l.content as C);
}

/**
 * O bloco visto como um item com tempo: usa o primeiro conteúdo no ar como
 * referência (todos os conteúdos de um bloco dividem o mesmo tempo, exceto
 * vídeos "até o fim"). Bloco sem conteúdo no ar fica sem conteúdo.
 */
export function blockAsTimed<C extends TimedContent>(block: TimedBlock & { contents?: { is_enabled?: boolean; content?: C | null }[] }, now: Date = new Date()): TimedItem & { content: C | null } {
  const lead = liveBlockContents(block, now)[0] ?? null;
  return { duration_seconds: block.duration_seconds, is_enabled: block.is_enabled, content: lead };
}

/** Duração de uma volta do roteiro (blocos ligados e com conteúdo no ar). */
export function roteiroDuration(blocks: TimedBlock[], now: Date = new Date()): number {
  return totalDuration(blocks.map((b) => blockAsTimed(b, now)));
}
