const MAX_LENGTH = 100;

/** 前後の空白を除いたアルバム名を返す。1〜100文字でなければ null を返す。 */
export function normalizeAlbumName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  // 絵文字を2文字と数えないよう、DB の char_length と同じ単位で数える
  const length = [...name].length;
  return length >= 1 && length <= MAX_LENGTH ? name : null;
}
