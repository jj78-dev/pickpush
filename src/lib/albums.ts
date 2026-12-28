import "server-only";
import { createClient } from "./supabase/server";

// 見てよいアルバムかどうかは、DB の RLS が判定する

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 参加しているアルバムを、新しい順に返す。 */
export async function listAlbums() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("albums")
    .select("id, name, album_members(count)")
    .order("created_at", { ascending: false });
  if (error) {
    throw new Error("アルバムの一覧を取得できませんでした", { cause: error });
  }

  return data.map(({ id, name, album_members }) => ({
    id,
    name,
    memberCount: album_members[0]?.count ?? 0,
  }));
}

/** アルバムを返す。存在しない場合と、参加していない場合は null を返す。 */
export async function getAlbum(albumId: string) {
  if (!UUID_PATTERN.test(albumId)) return null;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("albums")
    .select("name, album_members(user_id, profiles(display_name))")
    .eq("id", albumId)
    .order("joined_at", { referencedTable: "album_members" })
    .maybeSingle();
  if (error) {
    throw new Error("アルバムを取得できませんでした", { cause: error });
  }
  if (!data) return null;

  return {
    name: data.name,
    members: data.album_members.map(({ user_id, profiles }) => ({
      id: user_id,
      name: profiles.display_name,
    })),
  };
}
