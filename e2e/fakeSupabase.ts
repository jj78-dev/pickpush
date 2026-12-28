/**
 * 画面テスト専用の、Supabase の代役。
 *
 * 本物のマイグレーションを適用した PGlite につなぐため、RLS と DB 関数の規則は本番と同じになる。
 * 一方、REST API の解釈は再現していない。アプリが使う読み取りを1つずつ SQL で書き、
 * 知らない問い合わせはエラーにする。
 */
import { createServer, type IncomingMessage } from "node:http";
import { createTestDatabase } from "../supabase/tests/testDatabase.ts";
import { FAKE_SUPABASE_PORT, type TestUser } from "./testUser.ts";

const KEY_ID = "e2e";
const algorithm = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
const keys = await crypto.subtle.generateKey(algorithm, true, [
  "sign",
  "verify",
]);
const publicJwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
const db = await createTestDatabase();

const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

/** 登録済みのユーザーを作り、ログイン中の Cookie に入る値を返す。 */
async function createSignedInUser(name: string): Promise<TestUser> {
  const id = await db.createUser(name);
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const metadata = { full_name: name };
  const unsigned = `${encode({ alg: "ES256", typ: "JWT", kid: KEY_ID })}.${encode(
    {
      sub: id,
      role: "authenticated",
      exp: expiresAt,
      user_metadata: metadata,
    },
  )}`;
  const signature = await crypto.subtle.sign(
    algorithm,
    keys.privateKey,
    Buffer.from(unsigned),
  );
  const accessToken = `${unsigned}.${Buffer.from(signature).toString("base64url")}`;
  const session = {
    access_token: accessToken,
    refresh_token: "unused",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: expiresAt,
    user: { id, user_metadata: metadata },
  };
  return { accessToken, cookieValue: `base64-${encode(session)}` };
}

async function getUserId(request: IncomingMessage) {
  const token = request.headers.authorization?.replace("Bearer ", "") ?? "";
  const [header, payload, signature] = token.split(".");
  if (!signature) throw new Error("ログイン情報がありません");
  const isValid = await crypto.subtle.verify(
    algorithm,
    keys.publicKey,
    Buffer.from(signature, "base64url"),
    Buffer.from(`${header}.${payload}`),
  );
  if (!isValid) throw new Error("ログイン情報の署名が不正です");
  return JSON.parse(Buffer.from(payload, "base64url").toString()).sub as string;
}

/** アプリが使う読み取り。キーは REST API に届く内容と一致させる。 */
const reads: Record<string, string> = {
  "albums?select=id,name,album_members(count)&order=created_at.desc": `
    select id, name, (
      select json_build_array(json_build_object('count', count(*)))
      from public.album_members where album_id = albums.id
    ) as album_members
    from public.albums order by created_at desc`,
  "albums?select=name,owner_id,album_invites(token,expires_at),album_members(user_id,profiles(display_name))&id=eq.$1&album_members.order=joined_at.asc": `
    select name, owner_id, (
      select json_build_object('token', token, 'expires_at', expires_at)
      from public.album_invites where album_id = albums.id
    ) as album_invites, (
      select json_agg(json_build_object(
        'user_id', user_id, 'profiles', json_build_object('display_name', display_name)
      ) order by joined_at)
      from public.album_members join public.profiles on profiles.id = user_id
      where album_id = albums.id
    ) as album_members
    from public.albums where id = $1`,
};

/** 1つの値ではなく、行の一覧を返す DB 関数。 */
const functionsReturningRows = new Set(["get_album_invite"]);

async function handle(request: IncomingMessage): Promise<[number, unknown]> {
  const url = new URL(request.url ?? "/", "http://fake");
  let text = "";
  for await (const chunk of request) text += chunk;
  const body = text ? JSON.parse(text) : {};

  if (url.pathname === "/health") return [200, {}];
  if (url.pathname === "/test/users") {
    return [200, await createSignedInUser(body.name)];
  }
  if (url.pathname === "/test/expire-invite") {
    await db.admin.query(
      "update public.album_invites set expires_at = now() where token = $1",
      [body.token],
    );
    return [200, {}];
  }
  if (url.pathname === "/auth/v1/.well-known/jwks.json") {
    return [200, { keys: [{ ...publicJwk, kid: KEY_ID, alg: "ES256" }] }];
  }
  if (url.pathname === "/auth/v1/logout") return [204, null];

  const rpcName = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/)?.[1];
  if (rpcName) {
    const names = Object.keys(body);
    if (!names.every((name) => /^[a-z_]+$/.test(name))) {
      throw new Error("引数の名前が不正です");
    }
    const args = names.map((name, index) => `${name} => $${index + 1}`);
    const call = `public.${rpcName}(${args.join(", ")})`;
    const [row] = await db.as<{ result: unknown }>(
      await getUserId(request),
      functionsReturningRows.has(rpcName)
        ? `select coalesce(json_agg(rows), '[]') as result from ${call} rows`
        : `select ${call} as result`,
      Object.values(body),
    );
    return [200, row.result];
  }

  if (request.method === "GET" && url.pathname.startsWith("/rest/v1/")) {
    const params: string[] = [];
    const query = decodeURIComponent(url.search).replace(
      /=eq\.([^&]*)/g,
      (_, value: string) => `=eq.$${params.push(value)}`,
    );
    const sql = reads[url.pathname.replace("/rest/v1/", "") + query];
    if (sql) return [200, await db.as(await getUserId(request), sql, params)];
  }
  throw new Error(`代役が対応していない要求です: ${request.method} ${url}`);
}

createServer(async (request, response) => {
  let status: number;
  let body: unknown;
  try {
    [status, body] = await handle(request);
  } catch (error) {
    const { code = "FAKE", message } = error as Error & { code?: string };
    if (code === "FAKE") console.error(message);
    status = 400;
    body = { code, message, details: null, hint: null };
  }
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(status === 204 ? undefined : JSON.stringify(body));
}).listen(FAKE_SUPABASE_PORT, "127.0.0.1");
