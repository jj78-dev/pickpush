export const MAX_PHOTOS_PER_USER = 100;
export const MAX_PHOTOS_PER_UPLOAD = 20;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export type SelectionProblem = "tooManyAtOnce" | "overLimit";

/** 選んだ枚数を追加できるか調べる。追加できるなら null を返す。 */
export function checkSelection(
  selectedCount: number,
  usedCount: number,
): SelectionProblem | null {
  if (selectedCount > MAX_PHOTOS_PER_UPLOAD) return "tooManyAtOnce";
  if (usedCount + selectedCount > MAX_PHOTOS_PER_USER) return "overLimit";
  return null;
}
