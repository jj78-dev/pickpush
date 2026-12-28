import "server-only";
import { PHOTO_BUCKET } from "./photoFiles";
import { createClient } from "./supabase/server";

const URL_LIFETIME_SECONDS = 60 * 60;
/** 別の端末でアップロード中の写真を、途中で片付けないための猶予。 */
const ABANDONED_AFTER_MS = 60 * 60 * 1000;

/** 自分の手元の写真を、すべてのアルバムの分まとめて返す（1人100枚まで）。 */
export async function getMyPhotos(userId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("photos")
    .select("id, album_id, width, height, created_at, uploaded_at")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error("写真を取得できませんでした", { cause: error });

  const abandonedBefore = Date.now() - ABANDONED_AFTER_MS;
  return {
    photos: data
      .filter(({ uploaded_at }) => uploaded_at !== null)
      .map(({ id, album_id, width, height }) => ({
        id,
        albumId: album_id,
        width,
        height,
      })),
    /** 上限に数える枚数。アップロードの途中の分も含む。 */
    usedCount: data.length,
    /** アップロードの途中で放置された写真。 */
    abandonedIds: data
      .filter(
        ({ created_at, uploaded_at }) =>
          uploaded_at === null &&
          new Date(created_at).getTime() < abandonedBefore,
      )
      .map(({ id }) => id),
  };
}

/** 非公開のファイルを表示するための、期限付き URL を返す。順番は paths と同じ。 */
export async function createPhotoUrls(paths: string[]): Promise<string[]> {
  if (paths.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from(PHOTO_BUCKET)
    .createSignedUrls(paths, URL_LIFETIME_SECONDS);
  if (error) {
    throw new Error("写真の URL を作れませんでした", { cause: error });
  }
  const urls = new Map(data.map(({ path, signedUrl }) => [path, signedUrl]));
  return paths.map((path) => urls.get(path) ?? "");
}
