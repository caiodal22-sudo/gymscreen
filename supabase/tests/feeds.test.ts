/**
 * Fontes automáticas (migration 0008): permissões, deduplicação, limpeza e
 * guarda do token do Instagram.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type Actor, type TestDb, type TestUser } from "./db";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let db: TestDb;
let owner: TestUser;
let editor: TestUser;
let outsider: TestUser;
let gym: string;
let otherGym: string;
let block: string;

async function rpc<T = Json>(actor: Actor, fn: string, args: Record<string, unknown>) {
  const names = Object.keys(args);
  const placeholders = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
  const rows = await db.as<{ r: T }>(actor, `select public.${fn}(${placeholders}) as r`, Object.values(args));
  return rows[0].r;
}

beforeAll(async () => {
  db = await createTestDb();
  owner = await db.createUser("dono@musclefit.com.br");
  editor = await db.createUser("editor@musclefit.com.br");
  outsider = await db.createUser("dono@outra.com.br");
  gym = await rpc<string>(owner, "create_gym", { p_name: "Musclefit Teste" });
  otherGym = await rpc<string>(outsider, "create_gym", { p_name: "Outra Academia" });
  await db.sql("insert into public.gym_members (gym_id, user_id, role) values ($1, $2, 'editor')", [gym, editor.id]);
  const playlist = (await db.sql<{ id: string }>("select id from public.playlists where gym_id = $1", [gym]))[0].id;
  block = (
    await db.as<{ id: string }>(
      editor,
      "insert into public.playlist_items (gym_id, playlist_id, position, title, source, duration_seconds) values ($1, $2, 0, 'Motivação', 'youtube', 10) returning id",
      [gym, playlist],
    )
  )[0].id;
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("fontes dos blocos", () => {
  let feed: string;

  it("editor cria fonte do YouTube; configuração inválida é recusada", async () => {
    const rows = await db.as<{ id: string; last_status: string }>(
      editor,
      `insert into public.block_feeds (gym_id, item_id, kind, config, max_items)
       values ($1, $2, 'youtube', $3, 8) returning id, last_status`,
      [gym, block, JSON.stringify({ channel_id: "UCabcdefghijklmnopqrstuv", exclude_shorts: true, title: "Jay Cutler" })],
    );
    feed = rows[0].id;
    expect(rows[0].last_status).toBe("pending");

    await expect(
      db.as(editor, "insert into public.block_feeds (gym_id, item_id, kind, config) values ($1, $2, 'youtube', '{\"channel_id\": \"xyz\"}')", [gym, block]),
    ).rejects.toThrow(/block_feeds_check/);
    await expect(
      db.as(editor, "insert into public.block_feeds (gym_id, item_id, kind, config) values ($1, $2, 'tiktok', '{}')", [gym, block]),
    ).rejects.toThrow(/violates check constraint/);
  });

  it("status da sincronização só é escrito pelo servidor", async () => {
    await expect(db.as(editor, "update public.block_feeds set last_status = 'ok' where id = $1", [feed])).rejects.toThrow(/permission denied/);
    await db.as(editor, "update public.block_feeds set max_items = 5 where id = $1", [feed]);
    await db.as("service_role", "update public.block_feeds set last_status = 'ok', last_count = 3, last_synced_at = now() where id = $1", [feed]);
    const row = await db.sql("select max_items, last_status, last_count from public.block_feeds where id = $1", [feed]);
    expect(row[0]).toMatchObject({ max_items: 5, last_status: "ok", last_count: 3 });
  });

  it("outra academia não vê nem cria fonte no bloco", async () => {
    expect(await db.as(outsider, "select id from public.block_feeds where id = $1", [feed])).toHaveLength(0);
    await expect(
      db.as(outsider, "insert into public.block_feeds (gym_id, item_id, kind, config) values ($1, $2, 'instagram_posts', '{}')", [otherGym, block]),
    ).rejects.toThrow(/foreign key/);
  });

  it("sincronização não duplica itens e o painel não forja itens de fonte", async () => {
    const insertFeedContent = (externalId: string) =>
      db.as(
        "service_role",
        `insert into public.contents (gym_id, type, title, data, feed_id, external_id, external_published_at)
         values ($1, 'youtube', $2, $3, $4, $5, now()) returning id`,
        [gym, `Vídeo ${externalId}`, JSON.stringify({ video_id: externalId }), feed, externalId],
      );
    await insertFeedContent("aaaaaaaaaaa");
    await expect(insertFeedContent("aaaaaaaaaaa")).rejects.toThrow(/contents_feed_external_key/);

    // O painel não consegue marcar um conteúdo como "de fonte"…
    const forged = await db.as<{ feed_id: string | null }>(
      editor,
      `insert into public.contents (gym_id, type, title, data, feed_id, external_id)
       values ($1, 'quote', 'Forjado', '{"text": "x"}', $2, 'zzz') returning feed_id`,
      [gym, feed],
    );
    expect(forged[0].feed_id).toBeNull();
    // …nem tirar a marca de um item automático.
    await db.as(editor, "update public.contents set title = 'Renomeado', feed_id = null where external_id = 'aaaaaaaaaaa'");
    const kept = await db.sql("select title, feed_id from public.contents where external_id = 'aaaaaaaaaaa'");
    expect(kept[0]).toMatchObject({ title: "Renomeado", feed_id: feed });
  });

  it("mídia copiada pela fonte fica marcada; envio do painel é sempre 'upload'", async () => {
    const fromPanel = await db.as<{ origin: string }>(
      editor,
      `insert into public.media_assets (gym_id, kind, storage_path, mime_type, size_bytes, origin)
       values ($1, 'image', $2, 'image/jpeg', 10, 'feed') returning origin`,
      [gym, `${gym}/painel.jpg`],
    );
    expect(fromPanel[0].origin).toBe("upload");
    const fromWorker = await db.as<{ origin: string }>(
      "service_role",
      `insert into public.media_assets (gym_id, kind, storage_path, mime_type, size_bytes, origin)
       values ($1, 'image', $2, 'image/jpeg', 10, 'feed') returning origin`,
      [gym, `${gym}/feeds/ig.jpg`],
    );
    expect(fromWorker[0].origin).toBe("feed");
  });

  it("valida moldura e link do post", async () => {
    const media = (await db.sql<{ id: string }>("select id from public.media_assets where storage_path like '%/feeds/ig.jpg'"))[0].id;
    await db.as(
      editor,
      `insert into public.contents (gym_id, type, title, media_id, data) values ($1, 'image', 'Post', $2, $3)`,
      [gym, media, JSON.stringify({ frame: "athlete", caption: "Treino com @elizaburatoo", mentions: ["@elizaburatoo"], permalink: "https://www.instagram.com/p/abc/" })],
    );
    await expect(
      db.as(editor, `insert into public.contents (gym_id, type, title, media_id, data) values ($1, 'image', 'Post', $2, '{"frame": "tiktok"}')`, [gym, media]),
    ).rejects.toThrow(/contents_check/);
    await expect(
      db.as(editor, `insert into public.contents (gym_id, type, title, media_id, data) values ($1, 'image', 'Post', $2, '{"permalink": "javascript:x"}')`, [gym, media]),
    ).rejects.toThrow(/contents_check/);
  });

  it("excluir a fonte apaga os itens dela e mantém o resto", async () => {
    const manual = await rpc<string>(editor, "create_block_content", {
      p_item_id: block,
      p_content: JSON.stringify({ type: "quote", title: "Manual", data: { text: "fica" } }),
    });
    await db.as(editor, "delete from public.block_feeds where id = $1", [feed]);
    const left = await db.sql<{ title: string }>("select title from public.contents where gym_id = $1 and (feed_id is not null or id = $2)", [gym, manual]);
    expect(left.map((r) => r.title)).toEqual(["Manual"]);
  });
});

describe("conexão do Instagram", () => {
  const account = { account_id: "17841400000000000", username: "musclefitindaiatuba", name: "Musclefit Indaiatuba", page_name: "Musclefit" };

  it("painel não grava nem lê o token", async () => {
    await expect(
      rpc(owner, "feed_worker_save_integration", {
        p_gym_id: gym,
        p_provider: "instagram",
        p_user_id: owner.id,
        p_account: JSON.stringify(account),
        p_access_token: "x".repeat(40),
      }),
    ).rejects.toThrow(/permission denied/);
    await expect(rpc(owner, "feed_worker_integration", { p_gym_id: gym, p_provider: "instagram" })).rejects.toThrow(/permission denied/);
  });

  it("servidor grava a conexão; a equipe vê a conta, nunca o token", async () => {
    await rpc("service_role", "feed_worker_save_integration", {
      p_gym_id: gym,
      p_provider: "instagram",
      p_user_id: owner.id,
      p_account: JSON.stringify(account),
      p_access_token: "token-secreto-".repeat(4),
    });
    const seen = await db.as<Json>(editor, "select * from public.gym_integrations where gym_id = $1", [gym]);
    expect(seen[0]).toMatchObject({ status: "connected", account_username: "musclefitindaiatuba" });
    expect(JSON.stringify(seen[0])).not.toContain("token-secreto");
    await expect(db.as(editor, "select * from private.integration_tokens")).rejects.toThrow(/permission denied/);
    expect(await db.as(outsider, "select * from public.gym_integrations where gym_id = $1", [gym])).toHaveLength(0);

    const forWorker = await rpc<Json>("service_role", "feed_worker_integration", { p_gym_id: gym, p_provider: "instagram" });
    expect(forWorker).toMatchObject({ account_id: account.account_id, access_token: "token-secreto-".repeat(4) });

    await rpc("service_role", "feed_worker_integration_error", { p_gym_id: gym, p_provider: "instagram", p_error: "Token revogado" });
    const errored = await db.sql("select status, last_error from public.gym_integrations where gym_id = $1", [gym]);
    expect(errored[0]).toMatchObject({ status: "error", last_error: "Token revogado" });
  });

  it("só admin desconecta, e o token vai junto", async () => {
    await expect(rpc(editor, "disconnect_integration", { p_gym_id: gym, p_provider: "instagram" })).rejects.toThrow(/forbidden/);
    await expect(rpc(outsider, "disconnect_integration", { p_gym_id: gym, p_provider: "instagram" })).rejects.toThrow(/forbidden/);
    await rpc(owner, "disconnect_integration", { p_gym_id: gym, p_provider: "instagram" });
    expect(await db.sql("select 1 from private.integration_tokens where gym_id = $1", [gym])).toHaveLength(0);
    expect(await db.sql("select 1 from public.gym_integrations where gym_id = $1", [gym])).toHaveLength(0);
  });
});

describe("chave do agendamento", () => {
  it("só o servidor lê a chave guardada no Vault", async () => {
    expect(await rpc("service_role", "feed_worker_cron_secret", {})).toBeNull();
    await db.sql("insert into vault.secrets (name, secret) values ('feeds_cron_secret', 'chave-gerada-no-banco')");
    expect(await rpc("service_role", "feed_worker_cron_secret", {})).toBe("chave-gerada-no-banco");
    await expect(rpc(owner, "feed_worker_cron_secret", {})).rejects.toThrow(/permission denied/);
    await expect(rpc("anon", "feed_worker_cron_secret", {})).rejects.toThrow(/permission denied/);
  });
});
