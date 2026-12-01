import { createClient } from "@supabase/supabase-js";
import { env } from "./env";

/**
 * Cliente do painel: sessão persistida no navegador.
 * O player usa um cliente próprio (sem sessão) — ver src/player/runtime/api.ts.
 */
export const supabase = createClient(
  env.supabaseUrl || "http://localhost:54321",
  env.supabaseAnonKey || "missing-anon-key",
  {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  },
);

export { MEDIA_BUCKET, mediaPublicUrl } from "./media-url";
