/**
 * Store e Files do motor de sincronização sobre o Supabase (service_role).
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Files, Integration, Store } from "./sync-engine.ts";

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export function supabaseStore(sb: SupabaseClient): Store {
  return {
    async blockDuration(itemId) {
      const row = check(await sb.from("playlist_items").select("duration_seconds").eq("id", itemId).maybeSingle());
      return (row as { duration_seconds: number | null } | null)?.duration_seconds ?? null;
    },
    async existing(feedId) {
      return check(await sb.from("contents").select("id, external_id").eq("feed_id", feedId)) as { id: string; external_id: string }[];
    },
    async createContent(feed, content) {
      return check(await sb.rpc("feed_worker_create_content", { p_feed_id: feed.id, p_content: content })) as string;
    },
    async removeContents(ids) {
      if (ids.length) check(await sb.from("contents").delete().in("id", ids));
    },
    async insertMedia(gymId, m) {
      const row = check(
        await sb
          .from("media_assets")
          .insert({ gym_id: gymId, kind: m.kind, storage_path: m.path, mime_type: m.mime, size_bytes: m.size, original_name: m.name, origin: "feed" })
          .select("id")
          .single(),
      );
      return (row as { id: string }).id;
    },
    async orphanFeedMedia(gymId) {
      return check(await sb.rpc("feed_worker_orphan_media", { p_gym_id: gymId })) as { id: string; storage_path: string }[];
    },
    async deleteMedia(ids) {
      if (ids.length) check(await sb.from("media_assets").delete().in("id", ids));
    },
    async saveStatus(feedId, s) {
      const patch: Record<string, unknown> = { last_status: s.ok ? "ok" : "error", last_error: s.error ?? null, last_synced_at: new Date().toISOString() };
      if (s.count !== undefined && s.count !== null) patch.last_count = s.count;
      check(await sb.from("block_feeds").update(patch).eq("id", feedId));
    },
    async integration(gymId) {
      return check(await sb.rpc("feed_worker_integration", { p_gym_id: gymId, p_provider: "instagram" })) as Integration | null;
    },
    async integrationError(gymId, error) {
      check(await sb.rpc("feed_worker_integration_error", { p_gym_id: gymId, p_provider: "instagram", p_error: error }));
    },
  };
}

export function supabaseFiles(sb: SupabaseClient): Files {
  const bucket = sb.storage.from("media");
  return {
    async upload(path, bytes, mime) {
      const { error } = await bucket.upload(path, bytes, { contentType: mime, upsert: true, cacheControl: "31536000" });
      if (error) throw new Error(`Falha ao guardar o arquivo: ${error.message}`);
    },
    async remove(paths) {
      if (!paths.length) return;
      const { error } = await bucket.remove(paths);
      if (error) throw new Error(`Falha ao apagar arquivos: ${error.message}`);
    },
  };
}
