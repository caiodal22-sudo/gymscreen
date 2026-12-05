/**
 * sync-feeds — atualiza as fontes automáticas dos blocos.
 *
 * POST { mode: "cron" }            agendado (pg_cron); exige x-cron-secret
 * POST { feed_id }                  "Atualizar agora" no painel (editor+)
 * POST { action: "resolve_youtube", input }
 *                                    entende o link colado no painel e
 *                                    devolve canal/playlist com o título
 *
 * Publicada com verify_jwt = false: a autorização é feita aqui (JWT do
 * usuário ou segredo do agendamento).
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { extractChannelId, parseYoutubeFeed, parseYoutubeSource, youtubeFeedUrl } from "../_shared/feed-logic.ts";
import { corsHeaders, json } from "../_shared/http.ts";
import { sameSecret } from "../_shared/oauth-state.ts";
import { supabaseFiles, supabaseStore } from "../_shared/supabase-store.ts";
import { isDue, syncFeed, type Deps, type FeedRow } from "../_shared/sync-engine.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const CRON_SECRET = Deno.env.get("FEEDS_CRON_SECRET") ?? "";
const GRAPH_VERSION = Deno.env.get("META_GRAPH_VERSION") ?? "v26.0";
/** Tempo máximo de uma rodada (a função tem limite de execução). */
const BUDGET_MS = 110_000;

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

/** Chave do agendamento: secret da função ou, se não houver, a do Vault do banco. */
let cachedCronSecret = CRON_SECRET;
async function cronSecret(): Promise<string> {
  if (cachedCronSecret) return cachedCronSecret;
  const { data } = await admin.rpc("feed_worker_cron_secret");
  cachedCronSecret = typeof data === "string" ? data : "";
  return cachedCronSecret;
}

function deps(): Deps {
  return { store: supabaseStore(admin), files: supabaseFiles(admin), fetch, graphVersion: GRAPH_VERSION };
}

const YT_HEADERS = { "Accept-Language": "pt-BR,pt;q=0.9", "User-Agent": "Mozilla/5.0 (compatible; GymScreen/1.0)" };

async function resolveYoutube(input: string) {
  const source = parseYoutubeSource(input);
  if (!source) return { error: "Cole o link de um canal (youtube.com/@nome) ou de uma playlist do YouTube." };

  let config: { channel_id?: string; playlist_id?: string } = {};
  if (source.kind === "playlist") config = { playlist_id: source.playlistId };
  else if (source.kind === "channel") config = { channel_id: source.channelId };
  else {
    const page = await fetch(`https://www.youtube.com${source.kind === "handle" ? `/@${encodeURIComponent(source.handle)}` : source.path}`, { headers: YT_HEADERS });
    if (!page.ok) return { error: "Não encontramos esse canal no YouTube. Confira o endereço." };
    const channelId = extractChannelId(await page.text());
    if (!channelId) return { error: "Não conseguimos identificar o canal. Tente colar o link de uma playlist." };
    config = { channel_id: channelId };
  }

  // Lê o feed para conferir que existe e pegar o nome.
  const feed = await fetch(youtubeFeedUrl({ ...config, exclude_shorts: false }), { headers: YT_HEADERS });
  if (!feed.ok) return { error: "O YouTube não entregou a lista de vídeos dessa fonte. Ela é pública?" };
  const parsed = parseYoutubeFeed(await feed.text());
  return { config: { ...config, title: parsed.title ?? undefined, url: input.trim() }, videos: parsed.entries.length };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const body = (await req.json().catch(() => ({}))) as { mode?: string; feed_id?: string; action?: string; input?: string };

  if (body.mode === "cron") {
    if (!sameSecret(req.headers.get("x-cron-secret") ?? "", await cronSecret())) return json({ error: "forbidden" }, 403);
    const { data, error } = await admin.from("block_feeds").select("*").eq("is_enabled", true);
    if (error) return json({ error: error.message }, 500);
    const due = (data as FeedRow[]).filter((f) => isDue(f));
    const started = Date.now();
    const results = [];
    for (const feed of due) {
      if (Date.now() - started > BUDGET_MS) break;
      const r = await syncFeed(feed, deps());
      results.push({ id: feed.id, ok: r.ok, added: r.added, removed: r.removed, error: r.error });
    }
    return json({ due: due.length, ran: results.length, results });
  }

  const user = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
  const { data: auth } = await user.auth.getUser();
  if (!auth.user) return json({ error: "not_authenticated" }, 401);

  if (body.action === "resolve_youtube") {
    try {
      return json(await resolveYoutube(String(body.input ?? "")));
    } catch {
      return json({ error: "Sem resposta do YouTube agora. Tente de novo em instantes." });
    }
  }

  if (body.feed_id) {
    // RLS: só quem é da equipe (editor+) enxerga a fonte.
    const { data: feed } = await user.from("block_feeds").select("*").eq("id", body.feed_id).maybeSingle();
    if (!feed) return json({ error: "not_found" }, 404);
    return json(await syncFeed(feed as FeedRow, deps()));
  }

  return json({ error: "bad_request" }, 400);
});
