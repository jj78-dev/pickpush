"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { normalizeAlbumName } from "@/domain/albumName";
import { getCurrentUser } from "@/lib/currentUser";
import { createClient } from "@/lib/supabase/server";

/** アルバムを作って詳細画面へ移動する。作れなかったときは、理由を返す。 */
export async function createAlbum(
  _previousError: string | null,
  formData: FormData,
): Promise<string> {
  if (!(await getCurrentUser())) redirect("/login?next=/albums/new");

  const name = normalizeAlbumName(formData.get("name"));
  if (!name) return "1〜100文字で入力してください";

  const supabase = await createClient();
  const { data: albumId, error } = await supabase.rpc("create_album", {
    album_name: name,
  });
  if (error) {
    // 23505 は、重複を禁止した値が重なったときの PostgreSQL のエラーコード
    if (error.code === "23505") return "同じ名前のアルバムがすでにあります";
    if (error.message === "album_limit_reached") {
      return "作れるアルバムは10個までです";
    }
    console.error("アルバムの作成に失敗しました", error.code);
    return "作成できませんでした。もう一度お試しください";
  }

  revalidatePath("/albums");
  redirect(`/albums/${albumId}`);
}

export async function signOut() {
  const supabase = await createClient();
  // この端末だけログアウトする
  await supabase.auth.signOut({ scope: "local" });
  redirect("/");
}
