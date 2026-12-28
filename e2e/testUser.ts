import type { BrowserContext } from "@playwright/test";

export const FAKE_SUPABASE_PORT = 54399;
export const FAKE_SUPABASE_URL = `http://127.0.0.1:${FAKE_SUPABASE_PORT}`;

export type TestUser = { accessToken: string; cookieValue: string };

async function post<T>(path: string, body: unknown, token?: string) {
  const response = await fetch(`${FAKE_SUPABASE_URL}${path}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message);
  return result as T;
}

/** 新しいユーザーを作り、そのブラウザをログイン中にする。 */
export async function signIn(context: BrowserContext, name: string) {
  const user = await post<TestUser>("/test/users", { name });
  await context.addCookies([
    {
      // Supabase のライブラリが、接続先のホスト名の先頭から決める名前
      name: "sb-127-auth-token",
      value: user.cookieValue,
      domain: "localhost",
      path: "/",
    },
  ]);
  return user;
}

/** 画面を使わずに DB 関数を実行し、テストの前提を用意する。 */
export function callFunction(
  user: TestUser,
  name: string,
  args: Record<string, string | number>,
) {
  return post<string>(`/rest/v1/rpc/${name}`, args, user.accessToken);
}

/** 招待リンクを期限切れにする。 */
export function expireInvite(token: string) {
  return post("/test/expire-invite", { token });
}

/** 途中のまま残っている写真を、放置されたとみなす時間まで古くする。 */
export function abandonPhoto(photoId: string) {
  return post("/test/abandon-photo", { photoId });
}
