/**
 * instagram-auth — conecta o Instagram da academia (Login do Facebook para
 * Empresas: conta profissional ligada a uma Página do Facebook).
 *
 * POST { action: "status" }            o servidor está configurado?
 * POST { action: "start", gym_id }      (admin) devolve o endereço de login da Meta
 * GET  ?code=…&state=…                  retorno da Meta: troca o código pelo
 *                                        token da Página e volta ao painel
 *
 * Segredos (Supabase → Edge Functions → Secrets):
 *   META_APP_ID, META_APP_SECRET, APP_URL
 *   META_GRAPH_VERSION (opcional, padrão v26.0)
 *   META_LOGIN_CONFIG_ID (opcional: configuração do Login para Empresas)
 *
 * Publicada com verify_jwt = false (o retorno da Meta não tem JWT).
 */
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { signState, verifyState } from "../_shared/oauth-state.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const APP_ID = Deno.env.get("META_APP_ID") ?? "";
const APP_SECRET = Deno.env.get("META_APP_SECRET") ?? "";
const APP_URL = (Deno.env.get("APP_URL") ?? "").replace(/\/$/, "");
const VERSION = Deno.env.get("META_GRAPH_VERSION") ?? "v26.0";
const CONFIG_ID = Deno.env.get("META_LOGIN_CONFIG_ID") ?? "";
const SCOPES = ["instagram_basic", "pages_show_list", "pages_read_engagement", "business_management"];
const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/instagram-auth`;

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const configured = () => Boolean(APP_ID && APP_SECRET && APP_URL);

function backToPanel(result: "conectado" | "erro", reason?: string): Response {
  const url = new URL(`${APP_URL}/configuracoes`);
  url.searchParams.set("instagram", result);
  if (reason) url.searchParams.set("motivo", reason.slice(0, 200));
  return new Response(null, { status: 302, headers: { Location: url.toString() } });
}

async function graph<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`https://graph.facebook.com/${VERSION}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url);
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok || body.error) throw new Error(body.error?.message ?? `HTTP ${res.status}`);
  return body;
}

interface PageAccount {
  id: string;
  name: string;
  access_token: string;
  instagram_business_account?: { id: string; username?: string; name?: string };
}

async function handleCallback(url: URL): Promise<Response> {
  if (url.searchParams.get("error")) return backToPanel("erro", "Login cancelado na Meta.");
  const code = url.searchParams.get("code");
  const state = await verifyState(url.searchParams.get("state") ?? "", APP_SECRET);
  if (!code || !state) return backToPanel("erro", "O link de conexão venceu. Tente de novo.");

  try {
    const short = await graph<{ access_token: string }>("oauth/access_token", {
      client_id: APP_ID,
      client_secret: APP_SECRET,
      redirect_uri: REDIRECT_URI,
      code,
    });
    // Token de usuário de longa duração; o token da Página derivado dele não expira.
    const long = await graph<{ access_token: string }>("oauth/access_token", {
      grant_type: "fb_exchange_token",
      client_id: APP_ID,
      client_secret: APP_SECRET,
      fb_exchange_token: short.access_token,
    });
    const pages = await graph<{ data: PageAccount[] }>("me/accounts", {
      access_token: long.access_token,
      fields: "id,name,access_token,instagram_business_account{id,username,name}",
      limit: "100",
    });
    const withIg = pages.data.filter((p) => p.instagram_business_account);
    if (!withIg.length) {
      return backToPanel(
        "erro",
        "Nenhuma Página do Facebook com Instagram profissional ligado foi encontrada nesta conta.",
      );
    }
    const page = withIg[0];
    const ig = page.instagram_business_account!;
    const { error } = await admin.rpc("feed_worker_save_integration", {
      p_gym_id: state.gym_id,
      p_provider: "instagram",
      p_user_id: state.user_id,
      p_account: { account_id: ig.id, username: ig.username ?? null, name: ig.name ?? null, page_name: page.name },
      p_access_token: page.access_token,
      p_expires_at: null,
    });
    if (error) throw new Error(error.message);
    return backToPanel("conectado");
  } catch (e) {
    return backToPanel("erro", `A Meta recusou a conexão: ${e instanceof Error ? e.message : String(e)}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = new URL(req.url);

  if (req.method === "GET") {
    if (!configured()) return new Response("Integração com o Instagram não configurada.", { status: 503 });
    return handleCallback(url);
  }

  const body = (await req.json().catch(() => ({}))) as { action?: string; gym_id?: string };
  if (body.action === "status") return json({ configured: configured(), redirect_uri: REDIRECT_URI });

  if (body.action === "start") {
    if (!configured()) return json({ error: "not_configured" }, 503);
    const user = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      auth: { persistSession: false },
    });
    const { data: auth } = await user.auth.getUser();
    if (!auth.user) return json({ error: "not_authenticated" }, 401);
    const { data: member } = await admin
      .from("gym_members")
      .select("role")
      .eq("gym_id", body.gym_id ?? "")
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (!member || !["owner", "admin"].includes((member as { role: string }).role)) return json({ error: "forbidden" }, 403);

    const state = await signState({ gym_id: body.gym_id!, user_id: auth.user.id, exp: Date.now() + 15 * 60 * 1000 }, APP_SECRET);
    const dialog = new URL(`https://www.facebook.com/${VERSION}/dialog/oauth`);
    dialog.searchParams.set("client_id", APP_ID);
    dialog.searchParams.set("redirect_uri", REDIRECT_URI);
    dialog.searchParams.set("state", state);
    dialog.searchParams.set("response_type", "code");
    if (CONFIG_ID) dialog.searchParams.set("config_id", CONFIG_ID);
    else dialog.searchParams.set("scope", SCOPES.join(","));
    return json({ url: dialog.toString() });
  }

  return json({ error: "bad_request" }, 400);
});
