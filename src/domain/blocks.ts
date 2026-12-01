/**
 * Fontes de bloco e o modelo de roteiro pronto.
 * O modelo segue a grade usada nas academias da rede MuscleFit: motivação,
 * parceiros com QR Code, outras unidades, engajamento e orientações.
 */
import type { BlockRotation, BlockSource, ContentType } from "./types";

export interface BlockSourceMeta {
  source: BlockSource;
  label: string;
  /** Frase curta do que entra no bloco. */
  hint: string;
  /** Tipos de conteúdo oferecidos primeiro ao adicionar. */
  types: ContentType[];
  /** Cor de anilha (mesma paleta dos tipos de conteúdo). */
  plate: string;
}

export const BLOCK_SOURCES: Record<BlockSource, BlockSourceMeta> = {
  youtube: {
    source: "youtube",
    label: "YouTube",
    hint: "Cole links de vídeos. Cada volta mostra um trecho de um deles.",
    types: ["youtube"],
    plate: "var(--color-type-youtube)",
  },
  instagram: {
    source: "instagram",
    label: "Instagram",
    hint: "Fotos e vídeos de posts, com o @perfil na tela.",
    types: ["video", "image"],
    plate: "var(--color-type-video)",
  },
  announcement: {
    source: "announcement",
    label: "Comunicado",
    hint: "Avisos fixos escritos aqui no painel.",
    types: ["announcement", "quote", "qrcode"],
    plate: "var(--color-type-announcement)",
  },
  ad: {
    source: "ad",
    label: "Propaganda",
    hint: "Arte do parceiro com QR Code para o celular.",
    types: ["image", "video", "promotion"],
    plate: "var(--color-type-promotion)",
  },
  media: {
    source: "media",
    label: "Fotos e vídeos",
    hint: "Arquivos enviados do celular ou do computador.",
    types: ["image", "video"],
    plate: "var(--color-type-image)",
  },
  mixed: {
    source: "mixed",
    label: "Livre",
    hint: "Qualquer tipo de conteúdo.",
    types: ["image", "video", "youtube", "announcement", "promotion", "quote", "qrcode"],
    plate: "var(--color-type-quote)",
  },
};

export const BLOCK_SOURCE_ORDER: BlockSource[] = ["youtube", "instagram", "announcement", "ad", "media", "mixed"];

export interface BlockTemplate {
  title: string;
  purpose: string;
  source: BlockSource;
  rotation?: BlockRotation;
  resume?: boolean;
}

/** Roteiro de 10 blocos, 10 s cada (1min40s por volta). */
export const ROTEIRO_MODELO: BlockTemplate[] = [
  { title: "Vídeo motivacional", purpose: "Motivação e inspiração", source: "youtube", resume: true },
  { title: "Propaganda de parceiro", purpose: "Divulgação comercial com QR Code", source: "ad" },
  { title: "Vídeos de outras unidades", purpose: "Divulgação da rede e integração das unidades", source: "instagram", resume: true },
  { title: "Propaganda de parceiro", purpose: "Divulgação de parceiro e promoção", source: "ad" },
  { title: "Especialista e atletas", purpose: "Conteúdo fitness e autoridade", source: "youtube", resume: true },
  { title: "Desafio Momento Selfie", purpose: "Engajamento dos alunos", source: "announcement" },
  { title: "Comunicado institucional", purpose: "Informações e serviços da academia", source: "announcement" },
  { title: "Vídeo fitness", purpose: "Entretenimento e motivação", source: "youtube", rotation: "shuffle", resume: true },
  { title: "Competidores e atletas", purpose: "Reconhecimento e divulgação dos alunos", source: "media" },
  { title: "Professores e equipamentos", purpose: "Orientação e segurança dos alunos", source: "announcement" },
];

export const DEFAULT_BLOCK_SECONDS = 10;

/** "@perfil" normalizado, ou null se inválido. */
export function normalizeHandle(value: string): string | null {
  const h = value.trim().replace(/^@/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "");
  return /^[A-Za-z0-9._]{1,30}$/.test(h) ? `@${h}` : null;
}
