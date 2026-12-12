import "server-only";
import { createClient } from "./supabase/server";

export type CurrentUser = {
  id: string;
  name: string;
};

/** ログイン中のユーザーを返す。未ログインなら null を返す。 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const supabase = await createClient();
  // getSession は Cookie の内容を検証しないため、署名を検証する getClaims を使う
  const { data } = await supabase.auth.getClaims();
  if (!data) return null;

  const { sub, user_metadata } = data.claims;
  const name: unknown = user_metadata?.full_name ?? user_metadata?.name;
  return {
    id: sub,
    name: typeof name === "string" && name ? name : "名前未設定",
  };
}
