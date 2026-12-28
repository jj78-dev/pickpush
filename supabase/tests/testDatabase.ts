import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const migrationsDir = fileURLToPath(new URL("../migrations", import.meta.url));

// Supabase が用意する環境のうち、マイグレーションが必要とする部分の再現。
// 既定で広く権限が付く設定にして、マイグレーション側で絞れているかを確かめる
const supabaseEnvironment = `
  create role anon;
  create role authenticated;
  create schema auth;
  grant usage on schema auth, public to anon, authenticated;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (
    id text primary key, name text not null, public boolean,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id), name text,
    unique (bucket_id, name)
  );
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  grant all on storage.buckets, storage.objects to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`;

/** マイグレーションを適用した、テスト用のデータベースを作る。 */
export async function createTestDatabase(beforeMigrations = "") {
  const db = new PGlite();
  await db.exec(supabaseEnvironment);
  await db.exec(beforeMigrations);
  for (const file of (await readdir(migrationsDir)).sort()) {
    await db.exec(await readFile(`${migrationsDir}/${file}`, "utf8"));
  }

  async function run<Row>(
    role: "anon" | "authenticated",
    userId: string,
    sql: string,
    params: unknown[],
  ) {
    return db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [
        userId,
      ]);
      await tx.exec(`set local role ${role}`);
      return (await tx.query<Row>(sql, params)).rows;
    });
  }

  return {
    /** 管理者として実行する（RLS の対象外）。 */
    admin: db,
    /** ログイン中のユーザーとして実行する。 */
    as: <Row>(userId: string, sql: string, params: unknown[] = []) =>
      run<Row>("authenticated", userId, sql, params),
    /** 未ログインの状態で実行する。 */
    asAnonymous: <Row>(sql: string, params: unknown[] = []) =>
      run<Row>("anon", "", sql, params),
    async createUser(name: string | null) {
      const id = crypto.randomUUID();
      await db.query("insert into auth.users values ($1, $2)", [
        id,
        name === null ? null : { full_name: name },
      ]);
      return id;
    },
  };
}
