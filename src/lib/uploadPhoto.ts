import { MAX_FILE_BYTES } from "@/domain/photoLimits";
import { PHOTO_BUCKET, photoPath, thumbnailPath } from "./photoFiles";
import { type ResizedPhoto, resizePhoto } from "./resizePhoto";
import { createClient } from "./supabase/client";

const PHOTO_EDGE = 1200;
const THUMBNAIL_EDGE = 400;

/**
 * 写真を縮小して手元に保存する。ブラウザで動く。
 * 成功したら null を、失敗したら画面に出す理由を返す。
 */
export async function uploadPhoto(
  albumId: string,
  file: File,
): Promise<string | null> {
  if (file.size > MAX_FILE_BYTES) return "20MBを超えています";

  let photo: ResizedPhoto;
  let thumbnail: ResizedPhoto;
  try {
    const { photos } = await resizePhoto(file, [PHOTO_EDGE, THUMBNAIL_EDGE]);
    [photo, thumbnail] = photos;
  } catch {
    return "この形式の写真は読み込めません";
  }

  const supabase = createClient();
  // 先に DB で枠を確保する。確保した枠にしか、ファイルを保存できない
  const { data: photoId, error } = await supabase.rpc("create_photo", {
    target_album_id: albumId,
    photo_width: photo.width,
    photo_height: photo.height,
  });
  if (error) {
    return error.message === "photo_limit_reached"
      ? "保存できる枚数の上限に達しました"
      : "送信できませんでした";
  }

  const bucket = supabase.storage.from(PHOTO_BUCKET);
  const uploads = await Promise.all([
    bucket.upload(photoPath(photoId), photo.blob),
    bucket.upload(thumbnailPath(photoId), thumbnail.blob),
  ]);
  if (uploads.every((upload) => !upload.error)) {
    const { error } = await supabase.rpc("complete_photo", {
      target_photo_id: photoId,
    });
    if (!error) return null;
  }

  // 片付けにも失敗した場合は、1時間後以降に手元の画面を開いたときに消える
  await deletePhoto(photoId);
  return "送信できませんでした";
}

/** 写真のファイルと記録を消し、成功したかを返す。ブラウザで動く。 */
export async function deletePhoto(photoId: string): Promise<boolean> {
  const supabase = createClient();
  // 記録を先に消すと、ファイルを消す権限がなくなって取り残される
  const { error: fileError } = await supabase.storage
    .from(PHOTO_BUCKET)
    .remove([photoPath(photoId), thumbnailPath(photoId)]);
  if (fileError) return false;

  const { error } = await supabase.rpc("delete_photo", {
    target_photo_id: photoId,
  });
  return !error;
}
