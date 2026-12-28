export const PHOTO_BUCKET = "photos";

/** 保存場所でのファイル名。DB の権限の判定と一致させる。 */
export const photoPath = (photoId: string) => `${photoId}/photo.jpg`;
export const thumbnailPath = (photoId: string) => `${photoId}/thumbnail.jpg`;
