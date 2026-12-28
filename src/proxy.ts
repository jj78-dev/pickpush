import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/updateSession";

export function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // ログイン情報を使う画面だけで動かす
  matcher: ["/albums/:path*", "/invite/:path*", "/login"],
};
