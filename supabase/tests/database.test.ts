/**
 * Testes de banco: isolamento multi-tenant, papéis, pareamento de TVs,
 * manifesto do player, versionamento de conteúdo e storage.
 * Rodam contra um Postgres real com o stub do Supabase (ver db.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, deviceSecret, type TestDb, type TestUser } from "./db";

let db: TestDb;
let owner: TestUser; // dono da Academia A
let editor: TestUser; // editor da Academia A
let outsider: TestUser; // dono da Academia B
let gymA: string;
let gymB: string;
let mediaA: string;
let playlistA: string;
let contentA: string;
let contentB: string;
let screenId: string;
const tvSecret = deviceSecret("tv-recepcao");

type Json = Record<string, any>;

async function rpc<T = Json>(actor: TestUser | "anon", fn: string, args: Record<string, unknown>) {
  const names = Object.keys(args);
  const placeholders = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
  const rows = await db.as<{ r: T }>(actor, `select public.${fn}(${placeholders}) as r`, Object.values(args));
  return rows[0].r;
}

beforeAll(async () => {
  db = await createTestDb();
  owner = await db.createUser("dono@forca.com.br", "Ana Dona");
  editor = await db.createUser("editor@forca.com.br", "Edu Editor");
  outsider = await db.createUser("dono@outra.com.br", "Otto Outro");
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("cadastro e onboarding", () => {
  it("cria o perfil automaticamente ao cadastrar o usuário", async () => {
    const rows = await db.sql("select email, full_name, is_super_admin from public.profiles where id = $1", [owner.id]);
    expect(rows[0]).toMatchObject({ email: "dono@forca.com.br", full_name: "Ana Dona", is_super_admin: false });
  });

  it("create_gym cria a academia, o vínculo de proprietário e a playlist padrão", async () => {
    gymA = await rpc<string>(owner, "create_gym", { p_name: "Academia Força Total" });
    gymB = await rpc<string>(outsider, "create_gym", { p_name: "Outra Academia" });

    const gym = await db.as(owner, "select name, slug, timezone, plan, max_screens from public.gyms where id = $1", [gymA]);
    expect(gym[0]).toMatchObject({ name: "Academia Força Total", slug: "academia-forca-total", timezone: "America/Sao_Paulo", plan: "trial" });

    const members = await db.as(owner, "select role from public.gym_members where gym_id = $1 and user_id = $2", [gymA, owner.id]);
    expect(members[0].role).toBe("owner");

    const playlists = await db.as<{ id: string; name: string }>(owner, "select id, name from public.playlists where gym_id = $1", [gymA]);
    expect(playlists).toHaveLength(1);
    playlistA = playlists[0].id;
  });

  it("gera slug único quando o nome se repete", async () => {
    const other = await db.createUser("x@x.com");
    const id = await rpc<string>(other, "create_gym", { p_name: "Academia Força Total" });
    const rows = await db.sql<{ slug: string }>("select slug from public.gyms where id = $1", [id]);
    expect(rows[0].slug).toMatch(/^academia-forca-total-[0-9a-f]{6}$/);
  });

  it("rejeita fuso horário inválido", async () => {
    await expect(rpc(owner, "create_gym", { p_name: "Fuso Errado", p_timezone: "Marte/Olympus" })).rejects.toThrow(/Fuso horário inválido/);
  });

  it("usuário não consegue se tornar super admin", async () => {
    await expect(db.as(owner, "update public.profiles set is_super_admin = true where id = $1", [owner.id])).rejects.toThrow(/permission denied/);
    await db.as(owner, "update public.profiles set full_name = 'Ana Proprietária' where id = $1", [owner.id]);
    const rows = await db.sql("select full_name, is_super_admin from public.profiles where id = $1", [owner.id]);
    expect(rows[0]).toMatchObject({ full_name: "Ana Proprietária", is_super_admin: false });
  });

  it("proprietário não altera o próprio plano nem o limite de TVs", async () => {
    await expect(db.as(owner, "update public.gyms set max_screens = 999 where id = $1", [gymA])).rejects.toThrow(/permission denied/);
  });
});

describe("equipe e convites", () => {
  let token: string;

  it("admin cria convite; e-mail diferente não consegue aceitar", async () => {
    const [invite] = await db.as<Json>(
      owner,
      "select to_jsonb(i) as j from public.create_gym_invite(p_gym_id => $1, p_email => $2, p_role => 'editor') i",
      [gymA, "Editor@Forca.com.br"],
    ).then((rows) => rows.map((r) => r.j));
    token = invite.token;
    expect(invite.email).toBe("editor@forca.com.br");

    const info = await rpc<Json>("anon", "get_invite_info", { p_token: token });
    expect(info).toMatchObject({ status: "valid", gym_name: "Academia Força Total", role: "editor" });

    await expect(rpc(outsider, "accept_gym_invite", { p_token: token })).rejects.toThrow(/invite_email_mismatch/);
  });

  it("o convidado certo aceita e vira editor", async () => {
    const gymId = await rpc<string>(editor, "accept_gym_invite", { p_token: token });
    expect(gymId).toBe(gymA);
    const rows = await db.as(editor, "select role from public.gym_members where gym_id = $1 and user_id = $2", [gymA, editor.id]);
    expect(rows[0].role).toBe("editor");
    await expect(rpc(editor, "accept_gym_invite", { p_token: token })).rejects.toThrow(/invite_already_used/);
  });

  it("editor não convida, não muda papéis e não remove o proprietário", async () => {
    await expect(rpc(editor, "create_gym_invite", { p_gym_id: gymA, p_email: "y@y.com" })).rejects.toThrow(/forbidden/);
    await expect(rpc(editor, "update_member_role", { p_gym_id: gymA, p_user_id: editor.id, p_role: "admin" })).rejects.toThrow(/forbidden/);
    await expect(rpc(editor, "remove_member", { p_gym_id: gymA, p_user_id: owner.id })).rejects.toThrow(/forbidden/);
  });

  it("o último proprietário não pode ser rebaixado nem sair", async () => {
    await expect(rpc(owner, "update_member_role", { p_gym_id: gymA, p_user_id: owner.id, p_role: "admin" })).rejects.toThrow(/last_owner/);
    await expect(rpc(owner, "remove_member", { p_gym_id: gymA, p_user_id: owner.id })).rejects.toThrow(/last_owner/);
  });

  it("membros veem nome e e-mail dos colegas, mas não de outras academias", async () => {
    const seen = await db.as<{ email: string }>(editor, "select email from public.profiles order by email");
    expect(seen.map((r) => r.email)).toEqual(["dono@forca.com.br", "editor@forca.com.br"]);
  });
});

describe("conteúdo e isolamento entre academias", () => {
  it("editor envia mídia e cria conteúdos na própria academia", async () => {
    const media = await db.as<{ id: string }>(
      editor,
      `insert into public.media_assets (gym_id, kind, storage_path, mime_type, size_bytes, width, height)
       values ($1, 'image', $2, 'image/jpeg', 1000, 1920, 1080) returning id`,
      [gymA, `${gymA}/banner.jpg`],
    );
    mediaA = media[0].id;

    const rows = await db.as<{ id: string; created_by: string }>(
      editor,
      `insert into public.contents (gym_id, type, title, media_id, duration_seconds, created_by)
       values ($1, 'image', 'Banner de verão', $2, 20, $3) returning id, created_by`,
      [gymA, mediaA, outsider.id],
    );
    contentA = rows[0].id;
    // created_by é sempre o usuário real, não o enviado pelo cliente.
    expect(rows[0].created_by).toBe(editor.id);

    const b = await db.as<{ id: string }>(
      outsider,
      `insert into public.contents (gym_id, type, title, data) values ($1, 'quote', 'Frase B', '{"text":"Foco"}') returning id`,
      [gymB],
    );
    contentB = b[0].id;
  });

  it("valida os dados de cada tipo de conteúdo", async () => {
    await expect(
      db.as(editor, `insert into public.contents (gym_id, type, title, data) values ($1, 'youtube', 'Vídeo', '{"video_id":"curto"}')`, [gymA]),
    ).rejects.toThrow(/contents_check/);
    await expect(
      db.as(editor, `insert into public.contents (gym_id, type, title, data) values ($1, 'qrcode', 'QR', '{"url":"javascript:alert(1)"}')`, [gymA]),
    ).rejects.toThrow(/contents_check/);
    await expect(
      db.as(editor, `insert into public.contents (gym_id, type, title, data, play_full) values ($1, 'quote', 'Frase', '{"text":"Vai"}', true)`, [gymA]),
    ).rejects.toThrow(/contents_check/);
  });

  it("um usuário não vê nem altera dados de outra academia", async () => {
    const visible = await db.as(outsider, "select id from public.contents where gym_id = $1", [gymA]);
    expect(visible).toHaveLength(0);

    const updated = await db.as(outsider, "update public.contents set title = 'invadido' where id = $1 returning id", [contentA]);
    expect(updated).toHaveLength(0);

    await expect(
      db.as(outsider, `insert into public.contents (gym_id, type, title, data) values ($1, 'quote', 'x', '{"text":"x"}')`, [gymA]),
    ).rejects.toThrow(/row-level security/);

    const gyms = await db.as(outsider, "select id from public.gyms");
    expect(gyms.map((g) => g.id)).toEqual([gymB]);
  });

  it("não é possível colocar conteúdo de outra academia numa playlist", async () => {
    // O dono da B conhece o UUID de um conteúdo da A e tenta usá-lo na própria playlist.
    const pb = await db.as<{ id: string }>(outsider, "select id from public.playlists where gym_id = $1", [gymB]);
    const block = await db.as<{ id: string }>(
      outsider,
      "insert into public.playlist_items (gym_id, playlist_id) values ($1, $2) returning id",
      [gymB, pb[0].id],
    );
    await expect(
      db.as(outsider, "insert into public.playlist_item_contents (gym_id, item_id, content_id) values ($1, $2, $3)", [gymB, block[0].id, contentA]),
    ).rejects.toThrow(/foreign key/);
  });

  it("não é possível registrar mídia apontando para a pasta de outra academia", async () => {
    await expect(
      db.as(
        outsider,
        `insert into public.media_assets (gym_id, kind, storage_path, mime_type, size_bytes) values ($1, 'image', $2, 'image/png', 10)`,
        [gymB, `${gymA}/roubado.png`],
      ),
    ).rejects.toThrow(/media_assets_check/);
  });

  it("um registro não muda de academia", async () => {
    await expect(db.as(owner, "update public.contents set gym_id = $1 where id = $2", [gymB, contentA])).rejects.toThrow();
  });

  it("anon não lê nenhuma tabela", async () => {
    for (const table of ["gyms", "contents", "screens", "playlists", "media_assets", "play_logs", "profiles"]) {
      await expect(db.as("anon", `select 1 from public.${table} limit 1`)).rejects.toThrow(/permission denied/);
    }
  });

  it("mídia em uso não pode ser excluída", async () => {
    await expect(db.as(editor, "delete from public.media_assets where id = $1", [mediaA])).rejects.toThrow(/foreign key/);
  });
});

describe("playlists e programação", () => {
  let items: string[] = [];

  it("editor monta a playlist e reordena atomicamente", async () => {
    const yt = await db.as<{ id: string }>(
      editor,
      `insert into public.contents (gym_id, type, title, data, play_full) values ($1, 'youtube', 'Treino funcional', '{"video_id":"dQw4w9WgXcQ"}', true) returning id`,
      [gymA],
    );
    const promo = await db.as<{ id: string }>(
      editor,
      `insert into public.contents (gym_id, type, title, data, duration_seconds) values ($1, 'promotion', 'Plano anual', '{"headline":"Plano anual","highlight":"R$ 99/mês"}', 20) returning id`,
      [gymA],
    );
    const expired = await db.as<{ id: string }>(
      editor,
      `insert into public.contents (gym_id, type, title, data, starts_at, ends_at) values ($1, 'quote', 'Antiga', '{"text":"Ontem"}', now() - interval '3 days', now() - interval '1 day') returning id`,
      [gymA],
    );

    // Playlist comum: um bloco por conteúdo.
    for (const [i, id] of [contentA, yt[0].id, promo[0].id, expired[0].id].entries()) {
      const r = await db.as<{ id: string }>(
        editor,
        "insert into public.playlist_items (gym_id, playlist_id, position) values ($1, $2, $3) returning id",
        [gymA, playlistA, i],
      );
      await db.as(editor, "insert into public.playlist_item_contents (gym_id, item_id, content_id) values ($1, $2, $3)", [gymA, r[0].id, id]);
      items.push(r[0].id);
    }

    const reversed = [...items].reverse();
    await rpc(editor, "reorder_playlist_items", { p_playlist_id: playlistA, p_item_ids: reversed });
    const rows = await db.as<{ id: string }>(editor, "select id from public.playlist_items where playlist_id = $1 order by position", [playlistA]);
    expect(rows.map((r) => r.id)).toEqual(reversed);
    items = reversed;

    await expect(rpc(editor, "reorder_playlist_items", { p_playlist_id: playlistA, p_item_ids: reversed.slice(1) })).rejects.toThrow(/reorder_mismatch/);
  });

  it("programação: editor só lê, admin+ escreve", async () => {
    await expect(
      db.as(editor, "insert into public.schedules (gym_id, playlist_id) values ($1, $2)", [gymA, playlistA]),
    ).rejects.toThrow(/row-level security/);
    const rows = await db.as(
      owner,
      `insert into public.schedules (gym_id, playlist_id, days_of_week, start_time, end_time, priority)
       values ($1, $2, '{1,2,3,4,5}', '06:00', '10:00', 10) returning id`,
      [gymA, playlistA],
    );
    expect(rows).toHaveLength(1);
    await expect(
      db.as(owner, "insert into public.schedules (gym_id, playlist_id, days_of_week) values ($1, $2, '{7}')", [gymA, playlistA]),
    ).rejects.toThrow(/schedules_days_of_week_check/);
  });
});

describe("roteiro em blocos", () => {
  let roteiro: string;
  let blocks: { id: string; title: string; source: string }[] = [];

  it("cria um roteiro com blocos numa só chamada", async () => {
    roteiro = await rpc<string>(editor, "create_playlist_with_blocks", {
      p_gym_id: gymA,
      p_name: "Roteiro automático",
      p_blocks: JSON.stringify([
        { title: "Vídeo motivacional", purpose: "Motivação", source: "youtube", duration_seconds: 10, resume: true },
        { title: "Propaganda parceiro", source: "ad", duration_seconds: 10 },
        { title: "Outras unidades", source: "instagram", source_handle: "@muscleworldct", duration_seconds: 10, rotation: "shuffle" },
      ]),
    });
    blocks = await db.as(editor, "select id, title, source from public.playlist_items where playlist_id = $1 order by position", [roteiro]);
    expect(blocks.map((b) => b.title)).toEqual(["Vídeo motivacional", "Propaganda parceiro", "Outras unidades"]);
    const third = await db.sql("select source_handle, rotation, resume, duration_seconds from public.playlist_items where id = $1", [blocks[2].id]);
    expect(third[0]).toMatchObject({ source_handle: "@muscleworldct", rotation: "shuffle", resume: false, duration_seconds: 10 });

    await expect(
      rpc(editor, "create_playlist_with_blocks", { p_gym_id: gymA, p_name: "Ruim", p_blocks: JSON.stringify([{ source: "tiktok" }]) }),
    ).rejects.toThrow(/playlist_items_source_check/);
    // A falha não deixa playlist pela metade.
    const leftovers = await db.sql("select id from public.playlists where name = 'Ruim'");
    expect(leftovers).toHaveLength(0);
    await expect(
      rpc(outsider, "create_playlist_with_blocks", { p_gym_id: gymA, p_name: "Invasão", p_blocks: "[]" }),
    ).rejects.toThrow(/row-level security/);
  });

  it("adição rápida cria o conteúdo já dentro do bloco, com a duração do bloco", async () => {
    const ids: string[] = [];
    for (const video_id of ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"]) {
      ids.push(
        await rpc<string>(editor, "create_block_content", {
          p_item_id: blocks[0].id,
          p_content: JSON.stringify({ type: "youtube", title: `Motivação ${video_id[0]}`, data: { video_id, start_seconds: 30, credit: "@jaycutler" } }),
        }),
      );
    }
    const rows = await db.as<Json>(
      editor,
      `select c.title, c.duration_seconds, c.data, pic.position
       from public.playlist_item_contents pic join public.contents c on c.id = pic.content_id
       where pic.item_id = $1 order by pic.position`,
      [blocks[0].id],
    );
    expect(rows.map((r) => [r.title, r.position, r.duration_seconds])).toEqual([
      ["Motivação a", 0, 10],
      ["Motivação b", 1, 10],
      ["Motivação c", 2, 10],
    ]);
    expect(rows[0].data).toMatchObject({ start_seconds: 30, credit: "@jaycutler" });

    // Validação do conteúdo continua valendo e nada fica pela metade.
    const before = await db.sql("select count(*)::int as n from public.contents where gym_id = $1", [gymA]);
    await expect(
      rpc(editor, "create_block_content", { p_item_id: blocks[0].id, p_content: JSON.stringify({ type: "youtube", title: "x", data: { video_id: "curto" } }) }),
    ).rejects.toThrow(/contents_check/);
    const after = await db.sql("select count(*)::int as n from public.contents where gym_id = $1", [gymA]);
    expect(after[0].n).toBe(before[0].n);

    // Outra academia não enxerga o bloco.
    await expect(
      rpc(outsider, "create_block_content", { p_item_id: blocks[0].id, p_content: JSON.stringify({ type: "quote", title: "x", data: { text: "x" } }) }),
    ).rejects.toThrow(/block_not_found/);

    const links = await db.as<{ id: string }>(editor, "select id from public.playlist_item_contents where item_id = $1 order by position", [blocks[0].id]);
    const reversed = links.map((l) => l.id).reverse();
    await rpc(editor, "reorder_block_contents", { p_item_id: blocks[0].id, p_link_ids: reversed });
    const reordered = await db.as<{ id: string }>(editor, "select id from public.playlist_item_contents where item_id = $1 order by position", [blocks[0].id]);
    expect(reordered.map((r) => r.id)).toEqual(reversed);
    await expect(rpc(editor, "reorder_block_contents", { p_item_id: blocks[0].id, p_link_ids: reversed.slice(1) })).rejects.toThrow(/reorder_mismatch/);
  });

  it("valida QR Code e crédito nos conteúdos", async () => {
    const ok = await rpc<string>(editor, "create_block_content", {
      p_item_id: blocks[1].id,
      p_content: JSON.stringify({ type: "promotion", title: "Parceiro", data: { headline: "Instituto", qr_url: "https://exemplo.com.br/oferta", qr_label: "Aponte a câmera" } }),
    });
    expect(ok).toMatch(/^[0-9a-f-]{36}$/);
    await expect(
      rpc(editor, "create_block_content", {
        p_item_id: blocks[1].id,
        p_content: JSON.stringify({ type: "promotion", title: "Ruim", data: { headline: "x", qr_url: "javascript:alert(1)" } }),
      }),
    ).rejects.toThrow(/contents_check/);
    await expect(
      rpc(editor, "create_block_content", {
        p_item_id: blocks[1].id,
        p_content: JSON.stringify({ type: "youtube", title: "Ruim", data: { video_id: "aaaaaaaaaaa", start_seconds: "10" } }),
      }),
    ).rejects.toThrow(/contents_check/);
  });

  it("um vínculo não muda de bloco nem de conteúdo", async () => {
    const link = await db.as<{ id: string }>(editor, "select id from public.playlist_item_contents where item_id = $1 limit 1", [blocks[0].id]);
    await expect(
      db.as(editor, "update public.playlist_item_contents set item_id = $1 where id = $2", [blocks[1].id, link[0].id]),
    ).rejects.toThrow(/permission denied/);
    await db.as(editor, "update public.playlist_item_contents set is_enabled = false where id = $1", [link[0].id]);
    await db.as(editor, "update public.playlist_item_contents set is_enabled = true where id = $1", [link[0].id]);
  });

  it("outra academia não vê os conteúdos dos blocos", async () => {
    const rows = await db.as(outsider, "select id from public.playlist_item_contents where item_id = $1", [blocks[0].id]);
    expect(rows).toHaveLength(0);
  });

  it("excluir o roteiro apaga blocos e vínculos, mas mantém os conteúdos", async () => {
    const contentIds = await db.sql<{ content_id: string }>(
      "select content_id from public.playlist_item_contents where item_id = any($1)",
      [blocks.map((b) => b.id)],
    );
    await db.as(editor, "delete from public.playlists where id = $1", [roteiro]);
    const links = await db.sql("select id from public.playlist_item_contents where item_id = any($1)", [blocks.map((b) => b.id)]);
    expect(links).toHaveLength(0);
    const kept = await db.sql("select id from public.contents where id = any($1)", [contentIds.map((c) => c.content_id)]);
    expect(kept).toHaveLength(contentIds.length);
  });
});

describe("pareamento e API do player", () => {
  let code: string;

  it("a TV pede um código sem login", async () => {
    const res = await rpc<Json>("anon", "player_request_pairing", { p_device_secret: tvSecret, p_device_info: { ua: "Android TV" } });
    expect(res.ok).toBe(true);
    expect(res.status).toBe("pending");
    expect(res.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    code = res.code;

    // Pedir de novo devolve o mesmo código (TV recarregou a página).
    const again = await rpc<Json>("anon", "player_request_pairing", { p_device_secret: tvSecret });
    expect(again.code).toBe(code);

    const short = await rpc<Json>("anon", "player_request_pairing", { p_device_secret: "curto" });
    expect(short).toMatchObject({ ok: false, error: "invalid_secret" });
  });

  it("antes do pareamento a TV não acessa nada", async () => {
    expect(await rpc<Json>("anon", "player_get_manifest", { p_device_secret: tvSecret })).toMatchObject({ ok: false, error: "unpaired" });
    expect(await rpc<Json>("anon", "player_heartbeat", { p_device_secret: tvSecret })).toMatchObject({ ok: false, error: "unpaired" });
  });

  it("editor e usuários de outra academia não pareiam TVs", async () => {
    await expect(rpc(editor, "pair_screen", { p_gym_id: gymA, p_code: code, p_name: "Recepção" })).rejects.toThrow(/forbidden/);
    await expect(rpc(outsider, "pair_screen", { p_gym_id: gymA, p_code: code, p_name: "Recepção" })).rejects.toThrow(/forbidden/);
  });

  it("o proprietário pareia com o código (aceita minúsculas)", async () => {
    screenId = await rpc<string>(owner, "pair_screen", { p_gym_id: gymA, p_code: code.toLowerCase(), p_name: "TV Recepção", p_location: "Entrada" });
    const status = await rpc<Json>("anon", "player_pairing_status", { p_device_secret: tvSecret });
    expect(status).toMatchObject({ ok: true, status: "paired", screen_id: screenId, gym_id: gymA });

    const screen = await db.as(owner, "select name, default_playlist_id from public.screens where id = $1", [screenId]);
    expect(screen[0]).toMatchObject({ name: "TV Recepção", default_playlist_id: playlistA });

    await expect(rpc(owner, "pair_screen", { p_gym_id: gymA, p_code: code, p_name: "De novo" })).rejects.toThrow(/pairing_code_used/);
    await expect(rpc(owner, "pair_screen", { p_gym_id: gymA, p_code: "ZZZZZZ", p_name: "X" })).rejects.toThrow(/pairing_code_invalid/);
  });

  it("o segredo do aparelho não fica legível em lugar nenhum", async () => {
    const rows = await db.sql<{ secret_hash: Buffer }>("select secret_hash from private.screen_credentials where screen_id = $1", [screenId]);
    expect(rows[0].secret_hash.toString("utf8")).not.toContain("tv-recepcao");
    await expect(db.as(owner, "select * from private.screen_credentials")).rejects.toThrow(/permission denied/);
  });

  it("respeita o limite de TVs do plano", async () => {
    // Plano trial: 2 TVs. A segunda entra, a terceira não.
    const s2 = deviceSecret("tv-2");
    const c2 = (await rpc<Json>("anon", "player_request_pairing", { p_device_secret: s2 })).code;
    await rpc(owner, "pair_screen", { p_gym_id: gymA, p_code: c2, p_name: "TV Musculação" });

    const s3 = deviceSecret("tv-3");
    const c3 = (await rpc<Json>("anon", "player_request_pairing", { p_device_secret: s3 })).code;
    await expect(rpc(owner, "pair_screen", { p_gym_id: gymA, p_code: c3, p_name: "TV 3" })).rejects.toThrow(/screen_limit_reached/);

    // Trocar o aparelho de uma TV existente não conta como TV nova.
    const replaced = await rpc<string>(owner, "pair_screen", { p_gym_id: gymA, p_code: c3, p_name: "", p_replace_screen_id: screenId });
    expect(replaced).toBe(screenId);
    expect(await rpc<Json>("anon", "player_heartbeat", { p_device_secret: tvSecret })).toMatchObject({ ok: false, error: "unpaired" });
    expect(await rpc<Json>("anon", "player_heartbeat", { p_device_secret: s3 })).toMatchObject({ ok: true, screen_id: screenId });
  });

  it("manifesto traz só conteúdo ativo e válido, na ordem da playlist", async () => {
    const s3 = deviceSecret("tv-3");
    const m = await rpc<Json>("anon", "player_get_manifest", { p_device_secret: s3 });
    expect(m.ok).toBe(true);
    expect(m.gym).toMatchObject({ id: gymA, timezone: "America/Sao_Paulo" });
    expect(m.screen).toMatchObject({ id: screenId, default_playlist_id: playlistA });
    expect(m.schedules).toHaveLength(1);
    expect(m.schedules[0]).toMatchObject({ start_time: "06:00", end_time: "10:00", days_of_week: [1, 2, 3, 4, 5] });

    const playlist = m.playlists.find((p: Json) => p.id === playlistA);
    const titles = playlist.items.map((i: Json) => i.content.title);
    // Ordem invertida pelo teste de reordenação; a frase expirada não aparece.
    expect(titles).toEqual(["Plano anual", "Treino funcional", "Banner de verão"]);
    const banner = playlist.items.find((i: Json) => i.content.type === "image");
    expect(banner.content.media).toMatchObject({ kind: "image", path: `${gymA}/banner.jpg`, width: 1920 });

    // Nada da Academia B.
    expect(JSON.stringify(m)).not.toContain(contentB);
  });

  it("manifesto traz o rodízio de cada bloco e omite blocos sem conteúdo válido", async () => {
    const block = await db.as<{ id: string }>(
      editor,
      "insert into public.playlist_items (gym_id, playlist_id, position, title, source, rotation, resume, duration_seconds) values ($1, $2, 99, 'Motivação', 'youtube', 'shuffle', true, 10) returning id",
      [gymA, playlistA],
    );
    const empty = await db.as<{ id: string }>(
      editor,
      "insert into public.playlist_items (gym_id, playlist_id, position, title) values ($1, $2, 100, 'Vazio') returning id",
      [gymA, playlistA],
    );
    for (const [title, active] of [["Rodízio 1", true], ["Rodízio 2", true], ["Rodízio desligado", false]] as const) {
      const id = await rpc<string>(editor, "create_block_content", {
        p_item_id: block[0].id,
        p_content: JSON.stringify({ type: "quote", title, data: { text: title }, is_active: active }),
      });
      expect(id).toBeTruthy();
    }
    // Um conteúdo desligado só neste bloco também sai.
    const extra = await rpc<string>(editor, "create_block_content", {
      p_item_id: block[0].id,
      p_content: JSON.stringify({ type: "quote", title: "Só fora deste bloco", data: { text: "x" } }),
    });
    await db.as(editor, "update public.playlist_item_contents set is_enabled = false where content_id = $1", [extra]);

    const m = await rpc<Json>("anon", "player_get_manifest", { p_device_secret: deviceSecret("tv-3") });
    const playlist = m.playlists.find((p: Json) => p.id === playlistA);
    const item = playlist.items.find((i: Json) => i.id === block[0].id);
    expect(item).toMatchObject({ title: "Motivação", source: "youtube", rotation: "shuffle", resume: true, duration_seconds: 10 });
    expect(item.contents.map((c: Json) => c.title)).toEqual(["Rodízio 1", "Rodízio 2"]);
    expect(item.content.title).toBe("Rodízio 1");
    expect(playlist.items.some((i: Json) => i.id === empty[0].id)).toBe(false);

    await db.as(editor, "delete from public.playlist_items where id = any($1)", [[block[0].id, empty[0].id]]);
  });

  it("heartbeat grava status saneado e não muda a versão do conteúdo", async () => {
    const s3 = deviceSecret("tv-3");
    const before = await db.sql<{ content_version: string }>("select content_version from public.gyms where id = $1", [gymA]);
    const hb = await rpc<Json>("anon", "player_heartbeat", {
      p_device_secret: s3,
      p_status: { app_version: "0.1.0", content_title: "Plano anual", offline: "false", resolution: "1920x1080", hack: "x".repeat(5000) },
    });
    expect(hb.ok).toBe(true);
    expect(String(hb.version)).toBe(before[0].content_version);

    const screen = await db.as(owner, "select last_seen_at, player_status from public.screens where id = $1", [screenId]);
    expect(screen[0].last_seen_at).not.toBeNull();
    expect(screen[0].player_status).toEqual({ app_version: "0.1.0", content_title: "Plano anual", offline: false, resolution: "1920x1080" });

    const after = await db.sql<{ content_version: string }>("select content_version from public.gyms where id = $1", [gymA]);
    expect(after[0].content_version).toBe(before[0].content_version);
  });

  it("editar conteúdo incrementa a versão e avisa as TVs pelo Realtime", async () => {
    await db.sql("delete from realtime.messages");
    const before = await db.sql<{ content_version: string }>("select content_version from public.gyms where id = $1", [gymA]);
    await db.as(editor, "update public.contents set duration_seconds = 25 where id = $1", [contentA]);
    const after = await db.sql<{ content_version: string }>("select content_version from public.gyms where id = $1", [gymA]);
    expect(Number(after[0].content_version)).toBe(Number(before[0].content_version) + 1);

    const msgs = await db.sql<Json>("select topic, event, payload, private from realtime.messages");
    expect(msgs).toEqual([
      { topic: `gym:${gymA}`, event: "content_changed", payload: { version: Number(after[0].content_version) }, private: false },
    ]);

    const hb = await rpc<Json>("anon", "player_heartbeat", { p_device_secret: deviceSecret("tv-3") });
    expect(String(hb.version)).toBe(after[0].content_version);
  });

  it("comando remoto chega pelo heartbeat uma única vez", async () => {
    await rpc(editor, "send_screen_command", { p_screen_id: screenId, p_command: "identify" });
    const s3 = deviceSecret("tv-3");
    expect((await rpc<Json>("anon", "player_heartbeat", { p_device_secret: s3 })).command).toBe("identify");
    expect((await rpc<Json>("anon", "player_heartbeat", { p_device_secret: s3 })).command).toBeNull();
    await expect(rpc(outsider, "send_screen_command", { p_screen_id: screenId, p_command: "reload" })).rejects.toThrow(/forbidden/);
  });

  it("registra exibições em lote, sem duplicar, e alimenta o dashboard", async () => {
    const s3 = deviceSecret("tv-3");
    const now = new Date().toISOString();
    const events = [
      { id: "11111111-1111-4111-8111-111111111111", content_id: contentA, playlist_id: playlistA, started_at: now, duration_ms: 20000, completed: true },
      { id: "22222222-2222-4222-8222-222222222222", content_id: contentB, started_at: now, duration_ms: 5000, completed: false },
      { id: "33333333-3333-4333-8333-333333333333", content_id: contentA, started_at: "2001-01-01T00:00:00Z", duration_ms: 1000 },
    ];
    const first = await rpc<Json>("anon", "player_log_plays", { p_device_secret: s3, p_events: JSON.stringify(events) });
    expect(first).toEqual({ ok: true, inserted: 2 });
    const second = await rpc<Json>("anon", "player_log_plays", { p_device_secret: s3, p_events: JSON.stringify(events) });
    expect(second).toEqual({ ok: true, inserted: 0 });

    // O conteúdo da outra academia é registrado sem vínculo (content_id nulo).
    const logs = await db.as<Json>(owner, "select content_id, content_title from public.play_logs order by duration_ms desc");
    expect(logs).toEqual([
      { content_id: contentA, content_title: "Banner de verão" },
      { content_id: null, content_title: null },
    ]);

    const bad = await rpc<Json>("anon", "player_log_plays", { p_device_secret: s3, p_events: JSON.stringify([{ id: "não-é-uuid" }]) });
    expect(bad).toEqual({ ok: false, error: "invalid_payload" });

    const stats = await rpc<Json>(editor, "gym_dashboard_stats", { p_gym_id: gymA });
    expect(stats.plays_today).toBe(2);
    expect(stats.seconds_today).toBe(25);
    expect(stats.by_day).toHaveLength(7);
    expect(stats.top_contents[0]).toMatchObject({ content_id: contentA, plays: 1 });

    await expect(rpc(outsider, "gym_dashboard_stats", { p_gym_id: gymA })).rejects.toThrow(/forbidden/);
  });

  it("remover a TV desconecta o aparelho", async () => {
    await expect(db.as(editor, "delete from public.screens where id = $1 returning id", [screenId])).resolves.toHaveLength(0);
    await db.as(owner, "delete from public.screens where id = $1", [screenId]);
    expect(await rpc<Json>("anon", "player_get_manifest", { p_device_secret: deviceSecret("tv-3") })).toMatchObject({ ok: false, error: "unpaired" });
  });
});

describe("storage", () => {
  it("editor envia arquivos só para a pasta da própria academia", async () => {
    await db.as(editor, "insert into storage.objects (bucket_id, name) values ('media', $1)", [`${gymA}/foto.jpg`]);
    await expect(
      db.as(editor, "insert into storage.objects (bucket_id, name) values ('media', $1)", [`${gymB}/foto.jpg`]),
    ).rejects.toThrow(/row-level security/);
    await expect(
      db.as(editor, "insert into storage.objects (bucket_id, name) values ('media', 'sem-pasta.jpg')"),
    ).rejects.toThrow(/row-level security/);
    const visible = await db.as(outsider, "select name from storage.objects");
    expect(visible).toHaveLength(0);
  });
});

describe("super administrador", () => {
  it("só o super admin lista academias e altera planos", async () => {
    await expect(rpc(owner, "admin_list_gyms", {})).rejects.toThrow(/forbidden/);
    const sa = await db.createUser("ops@gymscreen.app");
    await db.sql("update public.profiles set is_super_admin = true where id = $1", [sa.id]);

    const rows = await db.as<Json>(sa, "select * from public.admin_list_gyms()");
    expect(rows.length).toBeGreaterThanOrEqual(2);
    await rpc(sa, "admin_update_gym_plan", { p_gym_id: gymA, p_plan: "pro", p_max_screens: 10 });
    const gym = await db.sql("select plan, max_screens from public.gyms where id = $1", [gymA]);
    expect(gym[0]).toEqual({ plan: "pro", max_screens: 10 });
  });
});
