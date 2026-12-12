import { type NextRequest, NextResponse } from "next/server";
import { safeRedirectPath } from "@/lib/safeRedirectPath";
import { createClient } from "@/lib/supabase/server";

/** Google での認証後に呼ばれ、受け取ったコードをログイン情報に交換する。 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const next = safeRedirectPath(searchParams.get("next"));
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, origin));
    console.error("ログイン情報の交換に失敗しました", error.code);
  }

  const loginUrl = new URL("/login", origin);
  loginUrl.searchParams.set("error", "1");
  loginUrl.searchParams.set("next", next);
  return NextResponse.redirect(loginUrl);
}
