/**
 * Servidor de teste ponta a ponta do PLAYER (somente para testes locais).
 *
 * - Serve o build de produção (dist/) com fallback de SPA.
 * - Implementa POST /rest/v1/rpc/<função> executando a função REAL no
 *   Postgres com o papel anon (como faz o PostgREST do Supabase).
 * - Serve GET /storage/v1/object/public/media/<caminho> a partir de uma pasta.
 *
 * Não substitui o Supabase: Auth, PostgREST completo, Storage e Realtime reais
 * só existem no projeto Supabase. Ver docs/TESTING.md.
 *
 * Uso: node tests/e2e/harness.mjs <dist> <media-dir> <database> [port]
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import pg from "pg";

const [distDir, mediaDir, database, portArg] = process.argv.slice(2);
const port = Number(portArg ?? 8787);
const pool = new pg.Pool({ host: process.env.TEST_PG_HOST ?? "/tmp/pg", port: 54322, user: "postgres", database, max: 4 });

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".mp4": "video/mp4",
};

const ALLOWED_RPC = new Set([
  "player_request_pairing",
  "player_pairing_status",
  "player_heartbeat",
  "player_get_manifest",
  "player_log_plays",
]);

export const rpcLog = [];

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", ...headers });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

function serveFile(res, path) {
  const type = TYPES[extname(path)] ?? "application/octet-stream";
  res.writeHead(200, { "content-type": type, "content-length": statSync(path).size, "access-control-allow-origin": "*" });
  createReadStream(path).pipe(res);
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "GET,POST,OPTIONS",
      });
      return res.end();
    }

    const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/);
    if (rpc && req.method === "POST") {
      const fn = rpc[1];
      if (!ALLOWED_RPC.has(fn)) return send(res, 404, { message: "function not found" });
      const args = JSON.parse((await readBody(req)) || "{}");
      const names = Object.keys(args);
      const params = names.map((n) => (typeof args[n] === "object" && args[n] !== null ? JSON.stringify(args[n]) : args[n]));
      const call = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query("set local role anon");
        await client.query("select set_config('request.jwt.claims', '{\"role\":\"anon\"}', true)");
        await client.query("select set_config('request.headers', $1, true)", [JSON.stringify({ "x-forwarded-for": "127.0.0.1" })]);
        const result = await client.query(`select public.${fn}(${call}) as r`, params);
        await client.query("commit");
        rpcLog.push({ fn, at: Date.now() });
        console.log(`[rpc] ${fn}`);
        return send(res, 200, JSON.stringify(result.rows[0].r));
      } catch (error) {
        await client.query("rollback");
        console.error(`[rpc] ${fn} falhou: ${error.message}`);
        return send(res, 400, { message: error.message, code: error.code });
      } finally {
        client.release();
      }
    }

    const media = url.pathname.match(/^\/storage\/v1\/object\/public\/media\/(.+)$/);
    if (media) {
      const file = normalize(join(mediaDir, decodeURIComponent(media[1])));
      if (!file.startsWith(normalize(mediaDir)) || !existsSync(file)) return send(res, 404, { message: "not found" });
      return serveFile(res, file);
    }

    if (url.pathname.startsWith("/realtime/") || url.pathname.startsWith("/auth/")) {
      return send(res, 503, { message: "não disponível no harness" });
    }

    // Arquivos do build + fallback de SPA
    const candidate = normalize(join(distDir, url.pathname));
    if (candidate.startsWith(normalize(distDir)) && existsSync(candidate) && statSync(candidate).isFile()) {
      return serveFile(res, candidate);
    }
    return serveFile(res, join(distDir, "index.html"));
  } catch (error) {
    console.error(error);
    send(res, 500, { message: String(error) });
  }
});

server.listen(port, () => console.log(`harness em http://localhost:${port}`));
