/**
 * Lógica pura das fontes automáticas (sem rede, sem Deno, sem banco).
 * Usada pela edge function sync-feeds e pelo painel; testada com vitest.
 */

// -----------------------------------------------------------------------------
// YouTube
// -----------------------------------------------------------------------------

export type YoutubeSource =
  | { kind: "playlist"; playlistId: string }
  | { kind: "channel"; channelId: string }
  | { kind: "handle"; handle: string }
  | { kind: "legacy"; path: string };

const PLAYLIST_RE = /^[A-Za-z0-9_-]{10,64}$/;
const CHANNEL_RE = /^UC[A-Za-z0-9_-]{22}$/;
const HANDLE_RE = /^[A-Za-z0-9._-]{3,30}$/;

/**
 * Entende o que a pessoa colou: link de playlist, de canal, @perfil ou o
 * link de um vídeo dentro de uma playlist. Vídeo solto não é fonte.
 */
export function parseYoutubeSource(input: string): YoutubeSource | null {
  const raw = input.trim();
  if (!raw) return null;
  if (raw.startsWith("@")) {
    const handle = raw.slice(1);
    return HANDLE_RE.test(handle) ? { kind: "handle", handle } : null;
  }
  if (CHANNEL_RE.test(raw)) return { kind: "channel", channelId: raw };
  if (/^(PL|UU|LL|FL|OL)[A-Za-z0-9_-]{8,62}$/.test(raw)) return { kind: "playlist", playlistId: raw };

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, "");
  if (host !== "youtube.com" && host !== "youtu.be") return null;

  const list = url.searchParams.get("list");
  if (list && PLAYLIST_RE.test(list) && !list.startsWith("RD")) return { kind: "playlist", playlistId: list };

  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "youtube.com" && parts.length > 0) {
    if (parts[0].startsWith("@")) {
      const handle = decodeURIComponent(parts[0].slice(1));
      return HANDLE_RE.test(handle) ? { kind: "handle", handle } : null;
    }
    if (parts[0] === "channel" && parts[1] && CHANNEL_RE.test(parts[1])) return { kind: "channel", channelId: parts[1] };
    if ((parts[0] === "c" || parts[0] === "user") && parts[1]) return { kind: "legacy", path: `/${parts[0]}/${parts[1]}` };
  }
  return null;
}

/** Acha o id do canal (UC…) no HTML da página do canal. */
export function extractChannelId(html: string): string | null {
  const patterns = [
    /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})"/,
    /<meta itemprop="identifier" content="(UC[A-Za-z0-9_-]{22})"/,
    /"externalId":"(UC[A-Za-z0-9_-]{22})"/,
    /"channelId":"(UC[A-Za-z0-9_-]{22})"/,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m) return m[1];
  }
  return null;
}

export interface YoutubeFeedConfig {
  playlist_id?: string;
  channel_id?: string;
  /** Só vídeos (sem Shorts, que são verticais). Padrão: true. */
  exclude_shorts?: boolean;
  title?: string;
  url?: string;
}

/**
 * Endereço do feed público do YouTube (últimos ~15 vídeos).
 * Canal sem Shorts usa a playlist "UULF" + id do canal sem o "UC".
 */
export function youtubeFeedUrl(config: YoutubeFeedConfig): string {
  if (config.playlist_id) return `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(config.playlist_id)}`;
  if (!config.channel_id) throw new Error("Fonte do YouTube sem canal nem playlist.");
  if (config.exclude_shorts !== false) {
    return `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF${config.channel_id.slice(2)}`;
  }
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${config.channel_id}`;
}

export interface YoutubeEntry {
  videoId: string;
  title: string;
  author: string | null;
  published: string | null;
}

function decodeXml(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .trim();
}

function tag(xml: string, name: string): string | null {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decodeXml(m[1]) : null;
}

/** Lê o Atom do YouTube. Ignora entradas sem id de vídeo válido. */
export function parseYoutubeFeed(xml: string): { title: string | null; entries: YoutubeEntry[] } {
  const head = xml.split("<entry")[0];
  const entries: YoutubeEntry[] = [];
  for (const block of xml.match(/<entry[\s>][\s\S]*?<\/entry>/g) ?? []) {
    const videoId = tag(block, "yt:videoId");
    if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) continue;
    const author = block.match(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>/);
    entries.push({
      videoId,
      title: tag(block, "title") ?? "Vídeo do YouTube",
      author: author ? decodeXml(author[1]) : null,
      published: tag(block, "published"),
    });
  }
  return { title: tag(head, "title"), entries };
}

// -----------------------------------------------------------------------------
// Instagram
// -----------------------------------------------------------------------------

export interface IgMedia {
  id: string;
  caption?: string;
  media_type: "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM" | string;
  media_product_type?: "FEED" | "REELS" | "STORY" | "AD" | string;
  media_url?: string;
  thumbnail_url?: string;
  permalink?: string;
  timestamp: string;
  username?: string;
  children?: { data: IgMedia[] };
}

export type IgFeedKind = "instagram_posts" | "instagram_stories" | "instagram_athletes";

export interface IgFeedConfig {
  /** Atletas: só estes perfis (vazio = qualquer @ citado). */
  include?: string[];
  /** Atletas: nunca estes perfis. */
  exclude?: string[];
  /** Posts: incluir reels (padrão true) e fotos (padrão true). */
  reels?: boolean;
  photos?: boolean;
}

export function normalizeHandle(value: string): string | null {
  const h = value.trim().replace(/^@/, "").replace(/\.+$/, "").toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(h) ? h : null;
}

/** Perfis citados na legenda (@perfil), sem repetir, sem a própria conta. */
export function extractMentions(caption: string | undefined, ownUsername?: string | null): string[] {
  if (!caption) return [];
  const own = ownUsername ? normalizeHandle(ownUsername) : null;
  const found: string[] = [];
  for (const m of caption.matchAll(/(^|[^A-Za-z0-9._@])@([A-Za-z0-9._]{1,30})/g)) {
    const h = normalizeHandle(m[2]);
    if (h && h !== own && !found.includes(h)) found.push(h);
  }
  return found.slice(0, 20);
}

export interface PlayableIgMedia {
  kind: "image" | "video";
  url: string;
}

/** Arquivo que a TV toca: o próprio post ou o 1º item do carrossel. */
export function playableMedia(m: IgMedia): PlayableIgMedia | null {
  if (m.media_type === "CAROUSEL_ALBUM") {
    const first = m.children?.data?.find((c) => c.media_url);
    return first ? playableMedia(first) : null;
  }
  if (!m.media_url) return null; // omitido (direitos autorais ou download desligado)
  if (m.media_type === "VIDEO") return { kind: "video", url: m.media_url };
  if (m.media_type === "IMAGE") return { kind: "image", url: m.media_url };
  return null;
}

export interface IgSelected {
  media: IgMedia;
  file: PlayableIgMedia;
  mentions: string[];
}

function newestFirst(a: IgMedia, b: IgMedia) {
  return Date.parse(b.timestamp) - Date.parse(a.timestamp);
}

/** Escolhe o que entra na TV para cada tipo de fonte do Instagram. */
export function selectInstagram(
  kind: IgFeedKind,
  media: IgMedia[],
  config: IgFeedConfig,
  ownUsername: string | null,
  max: number,
  now = new Date(),
): IgSelected[] {
  const include = (config.include ?? []).map(normalizeHandle).filter((h): h is string => Boolean(h));
  const exclude = new Set((config.exclude ?? []).map(normalizeHandle).filter((h): h is string => Boolean(h)));
  const out: IgSelected[] = [];

  for (const m of [...media].sort(newestFirst)) {
    if (out.length >= max) break;
    const file = playableMedia(m);
    if (!file) continue;

    if (kind === "instagram_stories") {
      if (now.getTime() - Date.parse(m.timestamp) > 24 * 3600 * 1000) continue;
      out.push({ media: m, file, mentions: extractMentions(m.caption, ownUsername) });
      continue;
    }

    if (m.media_product_type === "STORY" || m.media_product_type === "AD") continue;
    const isReel = m.media_product_type === "REELS" || (m.media_type === "VIDEO" && !m.media_product_type);

    if (kind === "instagram_posts") {
      if (isReel && config.reels === false) continue;
      if (!isReel && config.photos === false) continue;
      out.push({ media: m, file, mentions: extractMentions(m.caption, ownUsername) });
      continue;
    }

    // Atletas: posts da academia que citam alguém.
    let mentions = extractMentions(m.caption, ownUsername).filter((h) => !exclude.has(h));
    if (include.length) mentions = mentions.filter((h) => include.includes(h));
    if (mentions.length) out.push({ media: m, file, mentions });
  }
  return out;
}

/** Primeira linha da legenda, sem hashtags no fim, para o nome no painel. */
export function captionTitle(caption: string | undefined, fallback: string): string {
  const line = (caption ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.replace(/[#@][^\s]+/g, "").trim().length > 0);
  if (!line) return fallback;
  const clean = line.replace(/\s+/g, " ");
  return clean.length > 80 ? `${clean.slice(0, 79).trimEnd()}…` : clean;
}

// -----------------------------------------------------------------------------
// Sincronização
// -----------------------------------------------------------------------------

export interface ExistingItem {
  id: string;
  external_id: string;
}

/**
 * O que fazer depois de ler a fonte com sucesso: inserir os novos e remover
 * os que saíram da seleção (mais antigos que o limite ou apagados na origem).
 * Itens desligados no bloco continuam existindo (e desligados).
 */
export function planSync(existing: ExistingItem[], selectedIds: string[]): { insert: string[]; remove: string[] } {
  const have = new Set(existing.map((e) => e.external_id));
  const keep = new Set(selectedIds);
  return {
    insert: selectedIds.filter((id) => !have.has(id)),
    remove: existing.filter((e) => !keep.has(e.external_id)).map((e) => e.id),
  };
}

/** Extensão e tipo do arquivo baixado do Instagram. */
export function fileTypeFor(kind: "image" | "video", contentType: string | null): { ext: string; mime: string } | null {
  const ct = (contentType ?? "").split(";")[0].trim().toLowerCase();
  if (kind === "video") return ct === "video/webm" ? { ext: "webm", mime: ct } : { ext: "mp4", mime: "video/mp4" };
  if (ct === "image/png") return { ext: "png", mime: ct };
  if (ct === "image/webp") return { ext: "webp", mime: ct };
  if (ct === "image/gif") return { ext: "gif", mime: ct };
  if (ct === "" || ct === "image/jpeg" || ct === "image/jpg" || ct === "application/octet-stream") return { ext: "jpg", mime: "image/jpeg" };
  return null;
}
