/**
 * Cria o banco de teste E2E com as migrations reais e dados de exemplo.
 * Uso: node tests/e2e/seed.mjs <database> <media-dir>
 * Imprime JSON com ids úteis para o roteiro de teste.
 */
import { readdirSync, readFileSync, mkdirSync, copyFileSync, statSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const [database, mediaDir] = process.argv.slice(2);
const root = join(import.meta.dirname, "..", "..");
const cfg = { host: "/tmp/pg", port: 54322, user: "postgres" };

const admin = new pg.Client({ ...cfg, database: "postgres" });
await admin.connect();
await admin.query(`drop database if exists ${database} with (force)`);
await admin.query(`create database ${database}`);
await admin.end();

const db = new pg.Client({ ...cfg, database });
await db.connect();
await db.query("set client_min_messages = warning");
await db.query(readFileSync(join(root, "supabase/tests/supabase_stub.sql"), "utf8"));
for (const f of readdirSync(join(root, "supabase/migrations")).sort()) {
  await db.query(readFileSync(join(root, "supabase/migrations", f), "utf8"));
}

async function as(user, sql, params = []) {
  await db.query("begin");
  await db.query("set local role authenticated");
  await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user.id, email: user.email, role: "authenticated" })]);
  const r = await db.query(sql, params);
  await db.query("commit");
  return r.rows;
}

const owner = (await db.query("insert into auth.users (email, raw_user_meta_data) values ('dono@forcatotal.com.br', '{\"full_name\":\"Ana Ribeiro\"}') returning id, email")).rows[0];
const gymId = (await as(owner, "select public.create_gym(p_name => 'Academia Força Total') as id"))[0].id;
const playlistId = (await as(owner, "select id from public.playlists where gym_id = $1", [gymId]))[0].id;
await as(owner, "update public.gyms set brand_color = '#F2B705' where id = $1", [gymId]);

// Arquivos de mídia de teste (gerados pelo roteiro em Python antes do seed)
mkdirSync(join(mediaDir, gymId), { recursive: true });
copyFileSync(join(mediaDir, "_src", "promo.jpg"), join(mediaDir, gymId, "promo.jpg"));
copyFileSync(join(mediaDir, "_src", "clip.mp4"), join(mediaDir, gymId, "clip.mp4"));
copyFileSync(join(mediaDir, "_src", "long.mp4"), join(mediaDir, gymId, "long.mp4"));

const image = (await as(owner,
  `insert into public.media_assets (gym_id, kind, storage_path, mime_type, size_bytes, width, height, original_name)
   values ($1, 'image', $2, 'image/jpeg', $3, 1920, 1080, 'promo-verao.jpg') returning id`,
  [gymId, `${gymId}/promo.jpg`, statSync(join(mediaDir, gymId, "promo.jpg")).size]))[0].id;
const video = (await as(owner,
  `insert into public.media_assets (gym_id, kind, storage_path, mime_type, size_bytes, width, height, duration_seconds, original_name)
   values ($1, 'video', $2, 'video/mp4', $3, 1280, 720, 6, 'institucional.mp4') returning id`,
  [gymId, `${gymId}/clip.mp4`, statSync(join(mediaDir, gymId, "clip.mp4")).size]))[0].id;

const longVideo = (await as(owner,
  `insert into public.media_assets (gym_id, kind, storage_path, mime_type, size_bytes, width, height, duration_seconds, original_name)
   values ($1, 'video', $2, 'video/mp4', $3, 1280, 720, 15, 'treino-longo.mp4') returning id`,
  [gymId, `${gymId}/long.mp4`, statSync(join(mediaDir, gymId, "long.mp4")).size]))[0].id;

const contents = [
  ["promotion", "Plano anual", { headline: "Plano anual", highlight: "R$ 99/mês", body: "Matrícula grátis até 31 de dezembro.", footer: "Fale com a recepção" }, null, 8, false],
  ["image", "Banner de verão", {}, image, 6, false],
  ["quote", "Frase da semana", { text: "Disciplina é fazer o que precisa ser feito, mesmo sem vontade.", author: "Equipe Força Total" }, null, 6, false],
  ["youtube", "Treino de mobilidade", { video_id: "dQw4w9WgXcQ", muted: true }, null, 10, false],
  ["video", "Vídeo institucional", { muted: true }, video, 6, true],
  ["qrcode", "Matrícula online", { url: "https://forcatotal.com.br/matricula", headline: "Matricule-se pelo celular", caption: "Planos, horários e pagamento em 2 minutos." }, null, 6, false],
  ["announcement", "Horário de feriado", { headline: "Feriado de Natal: abrimos das 8h às 14h", body: "Dia 25/12. Aulas coletivas canceladas.", footer: "Boas festas!" }, null, 6, false],
];
// Playlist comum: um bloco por conteúdo.
const ids = [];
for (const [i, [type, title, data, mediaId, duration, playFull]] of contents.entries()) {
  const c = (await as(owner,
    `insert into public.contents (gym_id, type, title, data, media_id, duration_seconds, play_full) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [gymId, type, title, JSON.stringify(data), mediaId, duration, playFull]))[0].id;
  ids.push(c);
  const block = (await as(owner, "insert into public.playlist_items (gym_id, playlist_id, position) values ($1, $2, $3) returning id", [gymId, playlistId, i]))[0].id;
  await as(owner, "insert into public.playlist_item_contents (gym_id, item_id, content_id) values ($1, $2, $3)", [gymId, block, c]);
}

// Bloco com rodízio: um item diferente a cada volta (A, B, C, A…).
const rotationBlock = (await as(owner,
  "insert into public.playlist_items (gym_id, playlist_id, position, title, source, duration_seconds) values ($1, $2, 100, 'Rodízio', 'announcement', 4) returning id",
  [gymId, playlistId]))[0].id;
const rotationIds = [];
for (const letter of ["A", "B", "C"]) {
  rotationIds.push((await as(owner, "select public.create_block_content($1, $2) as id", [
    rotationBlock,
    JSON.stringify({ type: "announcement", title: `Rodízio ${letter}`, data: { headline: `Rodízio ${letter}` } }),
  ]))[0].id);
}

// Bloco "continuar de onde parou": vídeo de 15 s em trechos de 4 s, com QR Code e crédito.
const resumeBlock = (await as(owner,
  "insert into public.playlist_items (gym_id, playlist_id, position, title, source, source_handle, duration_seconds, resume) values ($1, $2, 101, 'Trechos', 'instagram', '@muscleworldct', 4, true) returning id",
  [gymId, playlistId]))[0].id;
const resumeContent = (await as(owner, "select public.create_block_content($1, $2) as id", [
  resumeBlock,
  JSON.stringify({ type: "video", title: "Vídeo em trechos", media_id: longVideo, data: { muted: true, qr_url: "https://exemplo.com.br/parceiro", qr_label: "Cupom do parceiro" } }),
]))[0].id;

// Molduras do Instagram: post da academia (foto vertical) e atleta (reel).
for (const f of ["post.jpg", "reel.mp4"]) copyFileSync(join(mediaDir, "_src", f), join(mediaDir, gymId, f));
const postMedia = (await as(owner,
  `insert into public.media_assets (gym_id, kind, storage_path, mime_type, size_bytes, width, height, original_name)
   values ($1, 'image', $2, 'image/jpeg', $3, 1080, 1350, 'post.jpg') returning id`,
  [gymId, `${gymId}/post.jpg`, statSync(join(mediaDir, gymId, "post.jpg")).size]))[0].id;
const reelMedia = (await as(owner,
  `insert into public.media_assets (gym_id, kind, storage_path, mime_type, size_bytes, width, height, duration_seconds, original_name)
   values ($1, 'video', $2, 'video/mp4', $3, 720, 1280, 8, 'reel.mp4') returning id`,
  [gymId, `${gymId}/reel.mp4`, statSync(join(mediaDir, gymId, "reel.mp4")).size]))[0].id;
const framedBlock = (await as(owner,
  "insert into public.playlist_items (gym_id, playlist_id, position, title, source, duration_seconds) values ($1, $2, 102, 'Instagram', 'instagram', 4) returning id",
  [gymId, playlistId]))[0].id;
for (const content of [
  { type: "image", title: "Post: treino de costas", media_id: postMedia, data: {
    frame: "instagram", account: "@musclefitindaiatuba", credit: "@musclefitindaiatuba",
    caption: "Treino de costas com a equipe toda hoje cedo. Quem vem amanhã?\n\n#musclefit #indaiatuba",
    permalink: "https://www.instagram.com/p/teste1/", posted_at: new Date(Date.now() - 3 * 3600e3).toISOString(), mentions: [] } },
  { type: "video", title: "Atleta @elizaburatoo", media_id: reelMedia, data: {
    frame: "athlete", account: "@musclefitindaiatuba", credit: "@elizaburatoo", muted: true,
    caption: "Preparação para o campeonato com @elizaburatoo e @ocarlamarombaofc 💪 #foco",
    permalink: "https://www.instagram.com/reel/teste2/", posted_at: new Date(Date.now() - 26 * 3600e3).toISOString(),
    mentions: ["@elizaburatoo", "@ocarlamarombaofc"] } },
]) {
  await as(owner, "select public.create_block_content($1, $2)", [framedBlock, JSON.stringify(content)]);
}
await as(owner, "update public.playlist_items set rotation = 'sequential' where id = $1", [framedBlock]);

await db.end();
console.log(JSON.stringify({ gymId, playlistId, owner, contentIds: ids, rotationIds, resumeContent }));
