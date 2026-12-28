"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// 作成者かどうかは、DB の関数が判定する

/** 招待リンクを作る。すでにあれば作り直す。失敗したら false を返す。 */
export async function issueInvite(albumId: string): Promise<boolean> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("issue_album_invite", {
    target_album_id: albumId,
  });
  if (error) console.error("招待リンクの発行に失敗しました", error.code);
  revalidatePath(`/albums/${albumId}`);
  return !error;
}

/** 招待リンクを無効にする。失敗したら false を返す。 */
export async function revokeInvite(albumId: string): Promise<boolean> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_album_invite", {
    target_album_id: albumId,
  });
  if (error) console.error("招待リンクの無効化に失敗しました", error.code);
  revalidatePath(`/albums/${albumId}`);
  return !error;
}
