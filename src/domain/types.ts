/**
 * Tipos das linhas do banco (espelham supabase/migrations).
 * Quando o projeto Supabase existir, estes tipos podem ser gerados com
 * `supabase gen types typescript` — mantenha os nomes para não quebrar imports.
 */

export type MemberRole = "editor" | "admin" | "owner";

export type ContentType =
  | "image"
  | "video"
  | "youtube"
  | "announcement"
  | "promotion"
  | "quote"
  | "qrcode";

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  is_super_admin: boolean;
  created_at: string;
}

export interface PlayerSettings {
  show_clock?: boolean;
  show_logo?: boolean;
}

export interface Gym {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  brand_color: string;
  logo_path: string | null;
  player_settings: PlayerSettings;
  plan: "trial" | "basic" | "pro" | "network";
  max_screens: number;
  trial_ends_at: string | null;
  content_version: number;
  created_at: string;
}

export interface GymMembership {
  gym_id: string;
  user_id: string;
  role: MemberRole;
  created_at: string;
  gym: Gym;
}

export interface GymMember {
  gym_id: string;
  user_id: string;
  role: MemberRole;
  created_at: string;
  profile: Pick<Profile, "id" | "email" | "full_name"> | null;
}

export interface GymInvite {
  id: string;
  gym_id: string;
  email: string;
  role: MemberRole;
  token: string;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

export interface PlayerStatus {
  app_version?: string;
  content_id?: string;
  content_title?: string;
  content_type?: ContentType;
  playlist_id?: string;
  playlist_name?: string;
  resolution?: string;
  user_agent?: string;
  offline?: boolean;
  cached_items?: number;
  uptime_seconds?: number;
  manifest_version?: number;
}

export interface Screen {
  id: string;
  gym_id: string;
  name: string;
  location: string | null;
  default_playlist_id: string | null;
  is_active: boolean;
  paired_at: string;
  last_seen_at: string | null;
  player_status: PlayerStatus;
  created_at: string;
}

export interface MediaAsset {
  id: string;
  gym_id: string;
  kind: "image" | "video";
  storage_path: string;
  thumbnail_path: string | null;
  original_name: string | null;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  created_at: string;
}

export interface YoutubeData {
  video_id: string;
  start_seconds?: number;
  muted?: boolean;
}
export interface VideoData {
  muted?: boolean;
}
export interface TextCardData {
  headline: string;
  body?: string;
  highlight?: string;
  footer?: string;
}
export interface QuoteData {
  text: string;
  author?: string;
}
export interface QrData {
  url: string;
  headline?: string;
  caption?: string;
}
/** Extras opcionais de qualquer conteúdo de mídia ou texto. */
export interface ContentExtras {
  /** QR Code no canto da tela (ex.: propaganda de parceiro). */
  qr_url?: string;
  qr_label?: string;
  /** Crédito na tela, ex.: "@muscleworldct". */
  credit?: string;
}

export type ContentData = Partial<YoutubeData & VideoData & TextCardData & QuoteData & QrData & ContentExtras> &
  Record<string, unknown>;

export interface Content {
  id: string;
  gym_id: string;
  type: ContentType;
  title: string;
  data: ContentData;
  media_id: string | null;
  duration_seconds: number;
  play_full: boolean;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  media?: MediaAsset | null;
  /** Criado por uma fonte automática (não apagar à mão: desligar no bloco). */
  feed_id?: string | null;
  external_published_at?: string | null;
}

export interface Playlist {
  id: string;
  gym_id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export type FeedKind = "youtube" | "instagram_posts" | "instagram_stories" | "instagram_athletes";

/** Fonte automática de um bloco: atualizada pela sincronização no servidor. */
export interface BlockFeed {
  id: string;
  gym_id: string;
  item_id: string;
  kind: FeedKind;
  config: {
    channel_id?: string;
    playlist_id?: string;
    title?: string;
    url?: string;
    exclude_shorts?: boolean;
    include?: string[];
    exclude?: string[];
    reels?: boolean;
    photos?: boolean;
  };
  max_items: number;
  is_enabled: boolean;
  last_synced_at: string | null;
  last_status: "pending" | "ok" | "error";
  last_error: string | null;
  last_count: number | null;
  created_at: string;
}

export interface GymIntegration {
  gym_id: string;
  provider: "instagram";
  status: "connected" | "error";
  account_id: string;
  account_username: string | null;
  account_name: string | null;
  page_name: string | null;
  connected_at: string;
  last_error: string | null;
}

/** De onde vem o conteúdo de um bloco (guia o painel; não restringe tipos). */
export type BlockSource = "youtube" | "instagram" | "announcement" | "ad" | "media" | "mixed";
export type BlockRotation = "sequential" | "shuffle";

/** Conteúdo dentro de um bloco do roteiro. */
export interface PlaylistItemContent {
  id: string;
  gym_id: string;
  item_id: string;
  content_id: string;
  position: number;
  is_enabled: boolean;
  created_at: string;
  content?: Content;
}

/**
 * Bloco do roteiro (tabela playlist_items). A cada volta da playlist o bloco
 * mostra o próximo dos seus conteúdos.
 */
export interface PlaylistItem {
  id: string;
  gym_id: string;
  playlist_id: string;
  position: number;
  /** Tempo de cada conteúdo do bloco; null = tempo padrão de cada conteúdo. */
  duration_seconds: number | null;
  is_enabled: boolean;
  created_at: string;
  title: string | null;
  purpose: string | null;
  source: BlockSource;
  source_handle: string | null;
  rotation: BlockRotation;
  resume: boolean;
  contents: PlaylistItemContent[];
  feeds?: BlockFeed[];
}

export interface Schedule {
  id: string;
  gym_id: string;
  playlist_id: string;
  screen_id: string | null;
  name: string | null;
  days_of_week: number[];
  start_time: string; // "HH:MM" ou "HH:MM:SS"
  end_time: string;
  starts_on: string | null; // "YYYY-MM-DD"
  ends_on: string | null;
  priority: number;
  is_active: boolean;
  created_at: string;
}

export interface DashboardStats {
  timezone: string;
  plays_today: number;
  seconds_today: number;
  by_day: { day: string; plays: number; seconds: number }[];
  top_contents: { content_id: string; title: string; type: ContentType; plays: number }[];
}
