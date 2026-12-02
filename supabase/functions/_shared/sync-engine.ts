/**
 * Motor de sincronização das fontes automáticas.
 *
 * Não conhece Deno nem supabase-js: recebe um Store (banco), um Files
 * (Storage) e um fetch. A edge function sync-feeds liga isso ao Supabase; os
 * testes ligam ao Postgres local e a respostas gravadas.
 */
import {
  captionTitle,
  fileTypeFor,
  parseYoutubeFeed,
  planSync,
  selectInstagram,
  youtubeFeedUrl,
  type IgFeedConfig,
  type IgFeedKind,
  type IgMedia,
  type YoutubeFeedConfig,
} from "./feed-logic.ts";

export type FeedKind = "youtube" | IgFeedKind;

export interface FeedRow {
  id: string;
  gym_id: string;
  item_id: string;
  kind: FeedKind;
  config: Record<string, unknown>;
  max_items: number;
  is_enabled: boolean;
  last_synced_at: string | null;
}

export interface NewContent {
  type: "youtube" | "image" | "video";
  title: string;
  data: Record<string, unknown>;
  media_id?: string | null;
  duration_seconds: number;
  ends_at?: string | null;
  external_id: string;
  external_published_at?: string | null;
}

export interface Integration {
  account_id: string;
  account_username: string | null;
  access_token: string;
}

export interface Store {
  blockDuration(itemId: string): Promise<number | null>;
  existing(feedId: string): Promise<{ id: string; external_id: string }[]>;
  /** Cria o conteúdo da fonte e o coloca no fim do bloco. */
  createContent(feed: FeedRow, content: NewContent): Promise<string>;
  removeContents(ids: string[]): Promise<void>;
  insertMedia(gymId: string, media: { path: string; kind: "image" | "video"; mime: string; size: number; name: string }): Promise<string>;
  /** Mídias copiadas por fontes que nenhum conteúdo usa mais. */
  orphanFeedMedia(gymId: string): Promise<{ id: string; storage_path: string }[]>;
  deleteMedia(ids: string[]): Promise<void>;
  saveStatus(feedId: string, status: { ok: boolean; error?: string | null; count?: number | null }): Promise<void>;
  integration(gymId: string): Promise<Integration | null>;
  integrationError(gymId: string, error: string | null): Promise<void>;
}

export interface Files {
  upload(path: string, bytes: Uint8Array, mime: string): Promise<void>;
  remove(paths: string[]): Promise<void>;
}

export interface Deps {
  store: Store;
  files: Files;
  fetch: typeof fetch;
  graphVersion?: string;
  now?: () => Date;
  /** Arquivos maiores que isso são pulados (limite do Storage). */
  maxFileBytes?: number;
}

export interface SyncResult {
  ok: boolean;
  added: number;
  removed: number;
  total: number;
  skipped: number;
  error?: string;
}

export class FeedError extends Error {
  constructor(
    message: string,
    readonly integration = false,
  ) {
    super(message);
  }
}

const DEFAULT_MAX_FILE = 45 * 1024 * 1024;

// -----------------------------------------------------------------------------
// YouTube
// -----------------------------------------------------------------------------

/** Vídeo pode ser incorporado? (e é horizontal, se Shorts estão fora) */
async function youtubeEmbeddable(f: typeof fetch, videoId: string, requireLandscape: boolean): Promise<boolean> {
  try {
    const res = await f(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`);
    if (!res.ok) return false;
    if (!requireLandscape) return true;
    const json = (await res.json()) as { width?: number; height?: number };
    return !(json.width && json.height && json.height > json.width);
  } catch {
    // Sem resposta do oEmbed: não bloqueia; a TV pula se não tocar.
    return true;
  }
}

async function syncYoutube(feed: FeedRow, deps: Deps) {
  const config = feed.config as YoutubeFeedConfig;
  const res = await deps.fetch(youtubeFeedUrl(config));
  if (!res.ok) throw new FeedError(`O YouTube não entregou a lista de vídeos (HTTP ${res.status}). Tentamos de novo na próxima rodada.`);
  const { title, entries } = parseYoutubeFeed(await res.text());
  const existing = await deps.store.existing(feed.id);
  const known = new Set(existing.map((e) => e.external_id));

  const selected: typeof entries = [];
  let skipped = 0;
  for (const entry of entries) {
    if (selected.length >= feed.max_items) break;
    if (known.has(entry.videoId) || (await youtubeEmbeddable(deps.fetch, entry.videoId, config.exclude_shorts !== false))) {
      selected.push(entry);
    } else {
      skipped += 1;
    }
  }

  const plan = planSync(existing, selected.map((e) => e.videoId));
  const duration = (await deps.store.blockDuration(feed.item_id)) ?? 15;
  const credit = config.title ?? title ?? null;
  for (const entry of selected.filter((e) => plan.insert.includes(e.videoId))) {
    await deps.store.createContent(feed, {
      type: "youtube",
      title: entry.title.slice(0, 160),
      data: { video_id: entry.videoId, muted: true, ...(entry.author || credit ? { credit: (entry.author ?? credit)!.slice(0, 60) } : {}) },
      duration_seconds: duration,
      external_id: entry.videoId,
      external_published_at: entry.published,
    });
  }
  if (plan.remove.length) await deps.store.removeContents(plan.remove);
  return { added: plan.insert.length, removed: plan.remove.length, total: selected.length, skipped };
}

// -----------------------------------------------------------------------------
// Instagram
// -----------------------------------------------------------------------------

const MEDIA_FIELDS = "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,username,children{media_type,media_url,thumbnail_url}";
const STORY_FIELDS = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,username";

async function graph<T>(deps: Deps, path: string, token: string): Promise<T> {
  const version = deps.graphVersion ?? "v26.0";
  const sep = path.includes("?") ? "&" : "?";
  const res = await deps.fetch(`https://graph.facebook.com/${version}/${path}${sep}access_token=${encodeURIComponent(token)}`);
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; type?: string } } & T;
  if (!res.ok || json.error) {
    const code = json.error?.code;
    // 190: token inválido/expirado; 10 e 200–299: permissão retirada.
    const integration = code === 190 || code === 10 || (typeof code === "number" && code >= 200 && code < 300);
    const msg = integration
      ? "A conexão com o Instagram perdeu a validade. Conecte de novo em Configurações."
      : `O Instagram recusou a leitura (${json.error?.message ?? `HTTP ${res.status}`}).`;
    throw new FeedError(msg, integration);
  }
  return json;
}

async function syncInstagram(feed: FeedRow, deps: Deps) {
  const integ = await deps.store.integration(feed.gym_id);
  if (!integ) throw new FeedError("Instagram não conectado. Conecte a conta da academia em Configurações.");
  const kind = feed.kind as IgFeedKind;
  const now = deps.now?.() ?? new Date();

  const path =
    kind === "instagram_stories"
      ? `${integ.account_id}/stories?fields=${STORY_FIELDS}&limit=50`
      : `${integ.account_id}/media?fields=${MEDIA_FIELDS}&limit=50`;
  const page = await graph<{ data?: IgMedia[] }>(deps, path, integ.access_token);
  await deps.store.integrationError(feed.gym_id, null);

  const selected = selectInstagram(kind, page.data ?? [], feed.config as IgFeedConfig, integ.account_username, feed.max_items, now);
  const existing = await deps.store.existing(feed.id);
  const plan = planSync(
    existing,
    selected.map((s) => s.media.id),
  );
  const duration = (await deps.store.blockDuration(feed.item_id)) ?? 10;
  const own = integ.account_username ? `@${integ.account_username}` : null;
  let added = 0;
  let skipped = 0;

  for (const item of selected.filter((s) => plan.insert.includes(s.media.id))) {
    const res = await deps.fetch(item.file.url);
    if (!res.ok) {
      skipped += 1;
      continue;
    }
    const type = fileTypeFor(item.file.kind, res.headers.get("content-type"));
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!type || bytes.byteLength === 0 || bytes.byteLength > (deps.maxFileBytes ?? DEFAULT_MAX_FILE)) {
      skipped += 1;
      continue;
    }
    const path = `${feed.gym_id}/feeds/${feed.id}/${item.media.id}.${type.ext}`;
    await deps.files.upload(path, bytes, type.mime);
    const mediaId = await deps.store.insertMedia(feed.gym_id, {
      path,
      kind: item.file.kind,
      mime: type.mime,
      size: bytes.byteLength,
      name: `instagram-${item.media.id}.${type.ext}`,
    });

    const athlete = kind === "instagram_athletes";
    const story = kind === "instagram_stories";
    const posted = item.media.timestamp;
    const mentions = item.mentions.map((h) => `@${h}`);
    await deps.store.createContent(feed, {
      type: item.file.kind,
      title: captionTitle(item.media.caption, story ? "Story do Instagram" : athlete ? `Atleta ${mentions[0]}` : "Post do Instagram").slice(0, 160),
      media_id: mediaId,
      data: {
        frame: athlete ? "athlete" : "instagram",
        credit: (athlete ? mentions[0] : own) ?? undefined,
        account: own ?? undefined,
        caption: (item.media.caption ?? "").slice(0, 2200),
        ...(item.media.permalink ? { permalink: item.media.permalink, qr_url: item.media.permalink, qr_label: "Ver no Instagram" } : {}),
        mentions,
        posted_at: posted,
        ...(story ? { story: true } : {}),
        ...(item.file.kind === "video" ? { muted: true } : {}),
      },
      duration_seconds: duration,
      // Story vence 24 h depois de publicado; a TV para de mostrar sozinha.
      ends_at: story ? new Date(Date.parse(posted) + 24 * 3600 * 1000).toISOString() : null,
      external_id: item.media.id,
      external_published_at: posted,
    });
    added += 1;
  }

  if (plan.remove.length) await deps.store.removeContents(plan.remove);
  return { added, removed: plan.remove.length, total: selected.length, skipped };
}

// -----------------------------------------------------------------------------

/** Remove do Storage e do banco as cópias que nenhum conteúdo usa mais. */
export async function cleanupOrphans(gymId: string, deps: Deps): Promise<number> {
  const orphans = await deps.store.orphanFeedMedia(gymId);
  if (!orphans.length) return 0;
  await deps.store.deleteMedia(orphans.map((o) => o.id));
  await deps.files.remove(orphans.map((o) => o.storage_path));
  return orphans.length;
}

/** Sincroniza uma fonte e grava o resultado nela. Nunca lança. */
export async function syncFeed(feed: FeedRow, deps: Deps): Promise<SyncResult> {
  try {
    const r = feed.kind === "youtube" ? await syncYoutube(feed, deps) : await syncInstagram(feed, deps);
    await cleanupOrphans(feed.gym_id, deps);
    const count = (await deps.store.existing(feed.id)).length;
    await deps.store.saveStatus(feed.id, { ok: true, error: null, count });
    return { ok: true, ...r };
  } catch (e) {
    const error = e instanceof FeedError ? e.message : `Falha inesperada: ${e instanceof Error ? e.message : String(e)}`;
    if (e instanceof FeedError && e.integration) await deps.store.integrationError(feed.gym_id, error).catch(() => undefined);
    await deps.store.saveStatus(feed.id, { ok: false, error: error.slice(0, 500) }).catch(() => undefined);
    return { ok: false, added: 0, removed: 0, total: 0, skipped: 0, error };
  }
}

/** Fontes que já passaram do intervalo (stories: 10 min; o resto: 50 min). */
export function isDue(feed: Pick<FeedRow, "kind" | "is_enabled" | "last_synced_at">, now = new Date()): boolean {
  if (!feed.is_enabled) return false;
  if (!feed.last_synced_at) return true;
  const minutes = feed.kind === "instagram_stories" ? 10 : 50;
  return now.getTime() - Date.parse(feed.last_synced_at) >= minutes * 60 * 1000;
}
