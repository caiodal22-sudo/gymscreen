import { env } from "./env";

export const MEDIA_BUCKET = "media";

/** URL pública (CDN) de um arquivo do bucket "media". Não depende do cliente Supabase. */
export function mediaPublicUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return `${env.supabaseUrl}/storage/v1/object/public/${MEDIA_BUCKET}/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
}
