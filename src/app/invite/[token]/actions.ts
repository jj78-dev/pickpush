"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/currentUser";
import { createClient } from "@/lib/supabase/server";

/** 招待を受けて参加し、アルバムへ移動する。参加できなければ理由を返す。 */
export async function joinAlbum(token: string): Promise<string> {
  if (!(await getCurrentUser())) {
    redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_album_invite", {
    invite_token: token,
  });
  if (error) {
    console.error("アルバムへの参加に失敗しました", error.code);
    return "参加できませんでした。もう一度お試しください";
  }
  // 自動生成の型には出ないが、無効なリンクでは null が返る
  const albumId: string | null = data;
  if (!albumId) {
    return "この招待リンクは使えなくなりました。招待した人に、新しいリンクを送ってもらってください";
  }

  revalidatePath("/albums");
  redirect(`/albums/${albumId}`);
}
