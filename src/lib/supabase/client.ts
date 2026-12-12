import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseConfig } from "./config";

/** ブラウザで使う Supabase クライアントを作る。 */
export function createClient() {
  const { url, publishableKey } = getSupabaseConfig();
  return createBrowserClient(url, publishableKey);
}
