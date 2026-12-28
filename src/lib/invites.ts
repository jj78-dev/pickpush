import "server-only";
import { isUuid } from "./isUuid";
import { createClient } from "./supabase/server";

/** 招待の内容を返す。期限切れや無効なリンクなら null を返す。 */
export async function getInvite(token: string) {
  if (!isUuid(token)) return null;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_album_invite", {
    invite_token: token,
  });
  if (error) {
    throw new Error("招待の内容を取得できませんでした", { cause: error });
  }

  const invite = data.at(0);
  if (!invite) return null;
  return {
    albumId: invite.album_id,
    albumName: invite.album_name,
    ownerName: invite.owner_name,
    isMember: invite.is_member,
  };
}
