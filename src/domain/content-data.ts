import type { ContentType } from "./types";

/** Campos de `data` que o formulário de conteúdo edita. */
const FORM_KEYS = new Set([
  "video_id",
  "start_seconds",
  "muted",
  "headline",
  "body",
  "footer",
  "highlight",
  "text",
  "author",
  "url",
  "caption",
  "qr_url",
  "qr_label",
  "credit",
]);

/**
 * Dados que o formulário não conhece e não pode perder ao salvar, como a
 * moldura, a legenda e o link de um post trazido do Instagram.
 */
export function preservedData(type: ContentType, data: Record<string, unknown> | undefined): Record<string, unknown> {
  const framed = (type === "image" || type === "video") && (data?.frame === "instagram" || data?.frame === "athlete");
  return Object.fromEntries(Object.entries(data ?? {}).filter(([k]) => !FORM_KEYS.has(k) || (framed && k === "caption")));
}
