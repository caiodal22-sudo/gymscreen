/**
 * Utilitários dos testes de banco.
 * Cria um banco novo, aplica o stub do Supabase + todas as migrations e
 * oferece helpers para executar SQL como anon ou como um usuário logado.
 *
 * Requer um Postgres 15+ acessível (variáveis TEST_PG_*). Veja docs/TESTING.md.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const root = join(import.meta.dirname, "..");

const baseConfig = {
  host: process.env.TEST_PG_HOST ?? "/tmp/pg",
  port: Number(process.env.TEST_PG_PORT ?? 54322),
  user: process.env.TEST_PG_USER ?? "postgres",
  password: process.env.TEST_PG_PASSWORD,
};

export interface TestUser {
  id: string;
  email: string;
}

export type Actor = TestUser | "anon" | "service_role";

export interface TestDb {
  client: pg.Client;
  /** SQL como dono do banco (ignora RLS). */
  sql<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** SQL com o papel e as claims do usuário (ou anon), como faria a API. */
  as<T = Record<string, unknown>>(actor: Actor, text: string, params?: unknown[]): Promise<T[]>;
  createUser(email: string, fullName?: string): Promise<TestUser>;
  /** Aplica as migrations que ficaram de fora com `stopBefore`. */
  applyRemaining(): Promise<void>;
  close(): Promise<void>;
}

/**
 * @param options.stopBefore aplica só as migrations anteriores a este arquivo
 *   (para testar a migração de dados existentes).
 */
export async function createTestDb(options: { stopBefore?: string } = {}): Promise<TestDb> {
  const dbName = `gymscreen_test_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
  const admin = new pg.Client({ ...baseConfig, database: "postgres" });
  await admin.connect();
  await admin.query(`create database ${dbName}`);
  await admin.end();

  const client = new pg.Client({ ...baseConfig, database: dbName });
  await client.connect();
  await client.query("set client_min_messages = warning");

  await client.query(readFileSync(join(root, "tests", "supabase_stub.sql"), "utf8"));
  const migrationsDir = join(root, "migrations");
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  const cut = options.stopBefore ? files.indexOf(options.stopBefore) : files.length;
  if (cut < 0) throw new Error(`Migration ${options.stopBefore} não existe`);
  const apply = async (list: string[]) => {
    for (const file of list) {
      try {
        await client.query(readFileSync(join(migrationsDir, file), "utf8"));
      } catch (error) {
        throw new Error(`Falha na migration ${file}: ${(error as Error).message}`);
      }
    }
  };
  await apply(files.slice(0, cut));
  const applyRemaining = () => apply(files.slice(cut));

  const sql: TestDb["sql"] = async (text, params) => {
    const res = await client.query(text, params as unknown[]);
    return res.rows;
  };

  const as: TestDb["as"] = async (actor, text, params) => {
    const role = actor === "anon" || actor === "service_role" ? actor : "authenticated";
    const claims =
      actor === "anon" || actor === "service_role"
        ? { role: actor }
        : { sub: actor.id, email: actor.email, role: "authenticated" };
    await client.query("begin");
    try {
      await client.query(`set local role ${role}`);
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
      const res = await client.query(text, params as unknown[]);
      await client.query("commit");
      return res.rows;
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  };

  const createUser: TestDb["createUser"] = async (email, fullName) => {
    const rows = await sql<{ id: string }>(
      "insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id",
      [email, JSON.stringify(fullName ? { full_name: fullName } : {})],
    );
    return { id: rows[0].id, email };
  };

  const close = async () => {
    await client.end();
    const cleanup = new pg.Client({ ...baseConfig, database: "postgres" });
    await cleanup.connect();
    await cleanup.query(`drop database if exists ${dbName} with (force)`);
    await cleanup.end();
  };

  return { client, sql, as, createUser, applyRemaining, close };
}

/** Segredo de aparelho com 48 caracteres, como o player gera. */
export function deviceSecret(seed: string): string {
  return `${seed}-`.padEnd(48, "x");
}
