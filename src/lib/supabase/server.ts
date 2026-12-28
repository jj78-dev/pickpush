import "server-only";
import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { getSupabaseConfig } from "./config";
import type { Database } from "./database.types";

/** サーバーで使う Supabase クライアントを、リクエストごとに作る。 */
export async function createClient() {
  // Supabase は有効期限の確認で現在時刻を読む。事前描画中は禁止されているため、
  // 以降の処理をリクエスト時まで遅らせる
  await io();
  const cookieStore = await cookies();
  const { url, publishableKey } = getSupabaseConfig();

  return createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // 画面の描画中は Cookie を書き込めない。更新は proxy.ts が行う
        }
      },
    },
  });
}
