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
  "photos?select=id,album_id,width,height,created_at,uploaded_at&owner_id=eq.$1&order=created_at.desc": `
    select id, album_id, width, height, created_at, uploaded_at
    from public.photos where owner_id = $1 order by created_at desc`,
};

/** 1つの値ではなく、行の一覧を返す DB 関数。 */
const functionsReturningRows = new Set(["get_album_invite"]);

/** 保存されたファイルの中身。見てよいかどうかは storage.objects の RLS で判定する。 */
const files = new Map<string, Buffer>();

async function handleStorage(
  request: IncomingMessage,
  path: string,
  body: Buffer,
): Promise<[number, unknown]> {
  const signedName = path.match(/^sign\/photos\/(.+)$/)?.[1];
  if (request.method === "GET" && signedName) {
    const file = files.get(signedName);
    return file ? [200, file] : [404, {}];
  }

  const userId = await getUserId(request);
  if (request.method === "POST" && path === "sign/photos") {
    const { paths } = JSON.parse(body.toString()) as { paths: string[] };
    const visible = await db.as<{ name: string }>(
      userId,
      "select name from storage.objects where name = any($1)",
      [paths],
    );
    return [
      200,
      paths.map((path) =>
        visible.some(({ name }) => name === path)
          ? {
              path,
              error: null,
              signedURL: `/object/sign/photos/${path}?token=x`,
            }
          : {
              path,
              error: "Either the object does not exist",
              signedURL: null,
            },
      ),
    ];
  }
  if (request.method === "DELETE" && path === "photos") {
    const { prefixes } = JSON.parse(body.toString());
    const deleted = await db.as<{ name: string }>(
      userId,
      "delete from storage.objects where bucket_id = 'photos' and name = any($1) returning name",
      [prefixes],
    );
    for (const { name } of deleted) files.delete(name);
    return [200, deleted];
  }
  const name = path.match(/^photos\/(.+)$/)?.[1];
  if (request.method === "POST" && name) {
    const form = await new Response(new Uint8Array(body), {
      headers: { "Content-Type": request.headers["content-type"] ?? "" },
    }).formData();
    const file = form.get("");
    if (!(file instanceof Blob) || file.type !== "image/jpeg") {
      throw new Error("JPEG だけを保存できます");
    }
    await db.as(
      userId,
      "insert into storage.objects (bucket_id, name) values ('photos', $1)",
      [name],
    );
    files.set(name, Buffer.from(await file.arrayBuffer()));
    return [200, { Id: name, Key: `photos/${name}` }];
  }
  throw new Error(`代役が対応していない要求です: ${request.method} ${path}`);
}

async function handle(request: IncomingMessage): Promise<[number, unknown]> {
  const url = new URL(request.url ?? "/", "http://fake");
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  const rawBody = Buffer.concat(chunks);

  // ブラウザは、別のサイトへの要求の前に許可を確かめる
  if (request.method === "OPTIONS") return [204, null];
  const storagePath = url.pathname.match(/^\/storage\/v1\/object\/(.+)$/)?.[1];
  if (storagePath) return handleStorage(request, storagePath, rawBody);
  const body = rawBody.length > 0 ? JSON.parse(rawBody.toString()) : {};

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
  if (url.pathname === "/test/abandon-photo") {
    await db.admin.query(
      "update public.photos set created_at = now() - interval '2 hours' where id = $1",
      [body.photoId],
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
  const isFile = Buffer.isBuffer(body);
  response.writeHead(status, {
    "Content-Type": isFile ? "image/jpeg" : "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "*",
    "Access-Control-Allow-Headers":
      request.headers["access-control-request-headers"] ?? "*",
  });
  if (status === 204) response.end();
  else response.end(isFile ? body : JSON.stringify(body));
}).listen(FAKE_SUPABASE_PORT, "127.0.0.1");
