/**
 * Motor de sincronização contra o Postgres real (como service_role), com
 * respostas gravadas do YouTube e do Instagram no lugar da internet.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { syncFeed, isDue, type Deps, type FeedRow, type Files, type Store } from "../functions/_shared/sync-engine";
import { createTestDb, type TestDb, type TestUser } from "./db";

let db: TestDb;
let owner: TestUser;
let gym: string;
let block: string;

const svc = <T = Record<string, unknown>>(text: string, params: unknown[] = []) => db.as<T>("service_role", text, params);

const store: Store = {
  async blockDuration(itemId) {
    return (await svc<{ d: number | null }>("select duration_seconds as d from public.playlist_items where id = $1", [itemId]))[0]?.d ?? null;
  },
  async existing(feedId) {
    return svc("select id, external_id from public.contents where feed_id = $1", [feedId]);
  },
  async createContent(feed, c) {
    return (await svc<{ id: string }>("select public.feed_worker_create_content($1, $2) as id", [feed.id, JSON.stringify(c)]))[0].id;
  },
  async removeContents(ids) {
    await svc("delete from public.contents where id = any($1)", [ids]);
  },
  async insertMedia(gymId, m) {
    return (
      await svc<{ id: string }>(
        `insert into public.media_assets (gym_id, kind, storage_path, mime_type, size_bytes, original_name, origin)
         values ($1, $2, $3, $4, $5, $6, 'feed') returning id`,
        [gymId, m.kind, m.path, m.mime, m.size, m.name],
      )
    )[0].id;
  },
  async orphanFeedMedia(gymId) {
    return svc("select * from public.feed_worker_orphan_media($1)", [gymId]);
  },
  async deleteMedia(ids) {
    await svc("delete from public.media_assets where id = any($1)", [ids]);
  },
  async saveStatus(feedId, s) {
    await svc(
      `update public.block_feeds set last_status = $2, last_error = $3, last_count = coalesce($4, last_count), last_synced_at = now() where id = $1`,
      [feedId, s.ok ? "ok" : "error", s.error ?? null, s.count ?? null],
    );
  },
  async integration(gymId) {
    return (await svc<{ r: never }>("select public.feed_worker_integration($1, 'instagram') as r", [gymId]))[0].r;
  },
  async integrationError(gymId, error) {
    await svc("select public.feed_worker_integration_error($1, 'instagram', $2)", [gymId, error]);
  },
};

const stored = new Map<string, number>();
const files: Files = {
  async upload(path, bytes) {
    stored.set(path, bytes.byteLength);
  },
  async remove(paths) {
    for (const p of paths) stored.delete(p);
  },
};

type Route = (url: URL) => Response | undefined;
function fakeFetch(routes: Route[]): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    for (const r of routes) {
      const res = r(url);
      if (res) return res;
    }
    return new Response("não encontrado", { status: 404 });
  }) as typeof fetch;
}

const atom = (entries: [string, string][]) => `<?xml version="1.0"?><feed xmlns:yt="x" xmlns="y"><title>Jay Cutler</title>${entries
  .map(([id, title]) => `<entry><yt:videoId>${id}</yt:videoId><title>${title}</title><author><name>JayCutlerTV</name></author><published>2026-12-01T10:00:00+00:00</published></entry>`)
  .join("")}</feed>`;

const oembed: Route = (url) => {
  if (url.pathname !== "/oembed") return undefined;
  const v = new URL(url.searchParams.get("url")!).searchParams.get("v");
  if (v === "bloqueado01") return new Response("Unauthorized", { status: 401 });
  const portrait = v === "shortvideo1";
  return Response.json({ width: portrait ? 113 : 200, height: portrait ? 200 : 113 });
};

async function feedRow(id: string): Promise<FeedRow> {
  return (await svc<FeedRow>("select * from public.block_feeds where id = $1", [id]))[0];
}

beforeAll(async () => {
  db = await createTestDb();
  owner = await db.createUser("dono@musclefit.com.br");
  gym = (await db.as<{ id: string }>(owner, "select public.create_gym(p_name => 'Musclefit Sync') as id"))[0].id;
  const playlist = (await db.sql<{ id: string }>("select id from public.playlists where gym_id = $1", [gym]))[0].id;
  block = (
    await db.as<{ id: string }>(
      owner,
      "insert into public.playlist_items (gym_id, playlist_id, position, title, duration_seconds) values ($1, $2, 0, 'Bloco', 10) returning id",
      [gym, playlist],
    )
  )[0].id;
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("YouTube", () => {
  let feedId: string;
  let xml = atom([
    ["videoaaaaa1", "Primeiro"],
    ["bloqueado01", "Não incorpora"],
    ["shortvideo1", "Short vertical"],
  ]);
  const deps = (): Deps => ({
    store,
    files,
    fetch: fakeFetch([(u) => (u.pathname === "/feeds/videos.xml" ? new Response(xml) : undefined), oembed]),
  });

  it("entra só o que pode tocar na TV, com a duração do bloco", async () => {
    feedId = (
      await db.as<{ id: string }>(
        owner,
        "insert into public.block_feeds (gym_id, item_id, kind, config) values ($1, $2, 'youtube', $3) returning id",
        [gym, block, JSON.stringify({ channel_id: "UCabcdefghijklmnopqrstuv" })],
      )
    )[0].id;
    const r = await syncFeed(await feedRow(feedId), deps());
    expect(r).toMatchObject({ ok: true, added: 1, skipped: 2 });
    const rows = await db.sql("select title, duration_seconds, data from public.contents where feed_id = $1", [feedId]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: "Primeiro", duration_seconds: 10, data: { video_id: "videoaaaaa1", credit: "JayCutlerTV", muted: true } });
    const links = await db.sql("select 1 from public.playlist_item_contents where item_id = $1", [block]);
    expect(links).toHaveLength(1);
    expect((await feedRow(feedId)) as unknown as { last_status: string }).toMatchObject({ last_status: "ok" });
  });

  it("vídeo novo entra; com limite 1, o mais antigo sai", async () => {
    xml = atom([
      ["videobbbbb2", "Novo"],
      ["videoaaaaa1", "Primeiro"],
    ]);
    expect(await syncFeed(await feedRow(feedId), deps())).toMatchObject({ ok: true, added: 1, removed: 0 });
    await db.as(owner, "update public.block_feeds set max_items = 1 where id = $1", [feedId]);
    expect(await syncFeed(await feedRow(feedId), deps())).toMatchObject({ ok: true, added: 0, removed: 1 });
    const titles = await db.sql<{ title: string }>("select title from public.contents where feed_id = $1", [feedId]);
    expect(titles.map((t) => t.title)).toEqual(["Novo"]);
  });

  it("falha do YouTube não apaga nada e fica registrada", async () => {
    const r = await syncFeed(await feedRow(feedId), { store, files, fetch: fakeFetch([() => new Response("erro", { status: 500 })]) });
    expect(r.ok).toBe(false);
    expect(await db.sql("select 1 from public.contents where feed_id = $1", [feedId])).toHaveLength(1);
    const f = await feedRow(feedId);
    expect(f).toMatchObject({ last_status: "error" });
    expect((f as unknown as { last_error: string }).last_error).toMatch(/HTTP 500/);
  });
});

describe("Instagram", () => {
  const posts = [
    { id: "p1", caption: "Treino de costas com @elizaburatoo 💪 #musclefit", media_type: "IMAGE", media_product_type: "FEED", media_url: "https://cdn.ig/p1.jpg", permalink: "https://www.instagram.com/p/p1/", timestamp: "2026-12-01T12:00:00+0000" },
    { id: "p2", caption: "Pódio! Parabéns @ocarlamarombaofc", media_type: "VIDEO", media_product_type: "REELS", media_url: "https://cdn.ig/p2.mp4", permalink: "https://www.instagram.com/reel/p2/", timestamp: "2026-12-01T11:00:00+0000" },
    { id: "p3", caption: "Horário de feriado", media_type: "IMAGE", media_product_type: "FEED", media_url: "https://cdn.ig/p3.jpg", permalink: "https://www.instagram.com/p/p3/", timestamp: "2026-12-01T10:00:00+0000" },
    { id: "p4", caption: "Reel com música protegida", media_type: "VIDEO", media_product_type: "REELS", permalink: "https://www.instagram.com/reel/p4/", timestamp: "2026-12-01T09:00:00+0000" },
  ];
  let graphPosts = posts;
  let graphError: { code: number; message: string } | null = null;
  const deps = (): Deps => ({
    store,
    files,
    now: () => new Date("2026-12-02T12:00:00Z"),
    fetch: fakeFetch([
      (u) => {
        if (u.hostname !== "graph.facebook.com") return undefined;
        if (u.searchParams.get("access_token") !== "token-da-pagina-musclefit-123456") return Response.json({ error: { code: 190, message: "bad token" } }, { status: 400 });
        if (graphError) return Response.json({ error: graphError }, { status: 400 });
        if (u.pathname.endsWith("/stories")) return Response.json({ data: [{ id: "s1", media_type: "IMAGE", media_url: "https://cdn.ig/s1.jpg", permalink: "https://www.instagram.com/stories/x/s1/", timestamp: "2026-12-02T08:00:00+0000" }] });
        return Response.json({ data: graphPosts });
      },
      (u) => (u.hostname === "cdn.ig" ? new Response(new Uint8Array(1024), { headers: { "content-type": u.pathname.endsWith(".mp4") ? "video/mp4" : "image/jpeg" } }) : undefined),
    ]),
  });

  async function addFeed(kind: string, config: object = {}) {
    return (
      await db.as<{ id: string }>(owner, "insert into public.block_feeds (gym_id, item_id, kind, config) values ($1, $2, $3, $4) returning id", [
        gym,
        block,
        kind,
        JSON.stringify(config),
      ])
    )[0].id;
  }

  it("sem conta conectada, avisa o que fazer", async () => {
    const id = await addFeed("instagram_posts");
    const r = await syncFeed(await feedRow(id), deps());
    expect(r.error).toMatch(/Instagram não conectado/);
    await db.as(owner, "delete from public.block_feeds where id = $1", [id]);
  });

  it("atletas: posts que citam alguém, com moldura de atleta e arquivo copiado", async () => {
    await db.as("service_role", "select public.feed_worker_save_integration($1, 'instagram', $2, $3, $4)", [
      gym,
      owner.id,
      JSON.stringify({ account_id: "17841400000000000", username: "musclefitindaiatuba" }),
      "token-da-pagina-musclefit-123456",
    ]);
    const id = await addFeed("instagram_athletes");
    const r = await syncFeed(await feedRow(id), deps());
    expect(r).toMatchObject({ ok: true, added: 2 });
    const rows = await db.sql<{ type: string; data: Record<string, unknown>; media_id: string }>(
      "select type, data, media_id from public.contents where feed_id = $1 order by external_published_at desc",
      [id],
    );
    expect(rows.map((r) => [r.type, r.data.frame, r.data.credit])).toEqual([
      ["image", "athlete", "@elizaburatoo"],
      ["video", "athlete", "@ocarlamarombaofc"],
    ]);
    expect(rows[0].data).toMatchObject({ qr_url: "https://www.instagram.com/p/p1/", account: "@musclefitindaiatuba" });
    expect([...stored.keys()].filter((k) => k.includes(`/feeds/${id}/`)).sort()).toEqual([`${gym}/feeds/${id}/p1.jpg`, `${gym}/feeds/${id}/p2.mp4`]);
  });

  it("post apagado no Instagram sai da TV e o arquivo é limpo", async () => {
    const id = (await db.sql<{ id: string }>("select id from public.block_feeds where kind = 'instagram_athletes'"))[0].id;
    graphPosts = posts.filter((p) => p.id !== "p2");
    expect(await syncFeed(await feedRow(id), deps())).toMatchObject({ ok: true, removed: 1 });
    expect(stored.has(`${gym}/feeds/${id}/p2.mp4`)).toBe(false);
    expect(await db.sql("select 1 from public.media_assets where storage_path like $1", [`%/${id}/p2.mp4`])).toHaveLength(0);
    graphPosts = posts;
  });

  it("posts e reels entram com a moldura do Instagram; reel sem arquivo é pulado", async () => {
    const id = await addFeed("instagram_posts");
    const r = await syncFeed(await feedRow(id), deps());
    expect(r).toMatchObject({ ok: true, added: 3 });
    const frames = await db.sql<{ f: string; c: string }>("select data->>'frame' as f, data->>'credit' as c from public.contents where feed_id = $1", [id]);
    expect(new Set(frames.map((f) => `${f.f} ${f.c}`))).toEqual(new Set(["instagram @musclefitindaiatuba"]));
  });

  it("story vence 24 h depois de publicado", async () => {
    const id = await addFeed("instagram_stories");
    await syncFeed(await feedRow(id), deps());
    const row = await db.sql<{ ends_at: Date }>("select ends_at from public.contents where feed_id = $1", [id]);
    expect(row[0].ends_at.toISOString()).toBe("2026-12-03T08:00:00.000Z");
  });

  it("token revogado marca a conexão com erro, sem apagar o que já está na TV", async () => {
    const id = (await db.sql<{ id: string }>("select id from public.block_feeds where kind = 'instagram_posts'"))[0].id;
    graphError = { code: 190, message: "Error validating access token" };
    const r = await syncFeed(await feedRow(id), deps());
    graphError = null;
    expect(r.error).toMatch(/Conecte de novo/);
    const integ = await db.sql("select status from public.gym_integrations where gym_id = $1", [gym]);
    expect(integ[0]).toMatchObject({ status: "error" });
    expect(await db.sql("select 1 from public.contents where feed_id = $1", [id])).toHaveLength(3);
    // Na próxima leitura bem-sucedida a conexão volta ao normal.
    await syncFeed(await feedRow(id), deps());
    expect((await db.sql("select status from public.gym_integrations where gym_id = $1", [gym]))[0]).toMatchObject({ status: "connected" });
  });
});

describe("agenda", () => {
  it("stories a cada 10 min, o resto a cada 50 min", () => {
    const now = new Date("2026-12-02T12:00:00Z");
    expect(isDue({ kind: "youtube", is_enabled: true, last_synced_at: null }, now)).toBe(true);
    expect(isDue({ kind: "youtube", is_enabled: true, last_synced_at: "2026-12-02T11:30:00Z" }, now)).toBe(false);
    expect(isDue({ kind: "instagram_stories", is_enabled: true, last_synced_at: "2026-12-02T11:45:00Z" }, now)).toBe(true);
    expect(isDue({ kind: "youtube", is_enabled: false, last_synced_at: null }, now)).toBe(false);
  });
});
