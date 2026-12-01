/**
 * Migration 0007 (blocos): playlists que já existiam continuam iguais.
 * Aplica as migrations até a 0006, cria dados no formato antigo, aplica a
 * 0007 e confere o resultado.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb, type TestUser } from "./db";

let db: TestDb;
let owner: TestUser;
let gym: string;
let playlist: string;
const items: string[] = [];
const contents: string[] = [];

beforeAll(async () => {
  db = await createTestDb({ stopBefore: "20261201000700_playlist_blocks.sql" });
  owner = await db.createUser("dono@legado.com.br");
  const r = await db.as<{ id: string }>(owner, "select public.create_gym(p_name => 'Academia Legado') as id");
  gym = r[0].id;
  playlist = (await db.sql<{ id: string }>("select id from public.playlists where gym_id = $1", [gym]))[0].id;

  for (const [i, text] of ["Primeira", "Segunda", "Terceira"].entries()) {
    const c = await db.as<{ id: string }>(
      owner,
      `insert into public.contents (gym_id, type, title, data) values ($1, 'quote', $2, jsonb_build_object('text', $2::text)) returning id`,
      [gym, text],
    );
    contents.push(c[0].id);
    const it = await db.as<{ id: string }>(
      owner,
      "insert into public.playlist_items (gym_id, playlist_id, content_id, position, duration_seconds, is_enabled) values ($1, $2, $3, $4, $5, $6) returning id",
      [gym, playlist, c[0].id, i, i === 1 ? 20 : null, i !== 2],
    );
    items.push(it[0].id);
  }
  await db.applyRemaining();
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("migração para blocos", () => {
  it("cada item antigo vira um bloco com o seu conteúdo, mantendo ordem, tempo e liga/desliga", async () => {
    const rows = await db.sql<Record<string, unknown>>(
      `select pi.id, pi.position, pi.duration_seconds, pi.is_enabled, pi.source, pi.rotation, pi.resume, pi.title,
              array_agg(pic.content_id) as content_ids
       from public.playlist_items pi
       join public.playlist_item_contents pic on pic.item_id = pi.id
       where pi.playlist_id = $1
       group by pi.id
       order by pi.position`,
      [playlist],
    );
    expect(rows.map((r) => r.id)).toEqual(items);
    expect(rows.map((r) => r.content_ids)).toEqual(contents.map((c) => [c]));
    expect(rows.map((r) => r.duration_seconds)).toEqual([null, 20, null]);
    expect(rows.map((r) => r.is_enabled)).toEqual([true, true, false]);
    expect(rows[0]).toMatchObject({ source: "mixed", rotation: "sequential", resume: false, title: null });
  });

  it("a coluna antiga deixa de existir", async () => {
    const cols = await db.sql(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'playlist_items' and column_name = 'content_id'",
    );
    expect(cols).toHaveLength(0);
  });

  it("avisa as TVs que o conteúdo mudou", async () => {
    const msgs = await db.sql<{ topic: string; event: string }>("select topic, event from realtime.messages where topic = $1", [`gym:${gym}`]);
    expect(msgs.some((m) => m.event === "content_changed")).toBe(true);
  });
});
