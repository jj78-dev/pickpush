import { fitWithin } from "@/domain/photoSize";

const JPEG_QUALITY = 0.8;

export type ResizedPhoto = { blob: Blob; width: number; height: number };

/**
 * 写真を、長辺が maxEdges それぞれに収まる JPEG に変換する。ブラウザで動く。
 *
 * 描き直すため、撮影場所や機種名などの付加情報（EXIF）は引き継がれない。
 * iPhone の Safari は EXIF を新しく付けるが、中身は色の種類と縦横の大きさだけ。
 * ブラウザが読めない形式なら例外を投げる。
 */
export async function resizePhoto(
  file: Blob,
  maxEdges: number[],
): Promise<{
  original: { width: number; height: number };
  photos: ResizedPhoto[];
}> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    // 撮影時の向きは、naturalWidth と drawImage の両方に反映される
    const original = {
      width: image.naturalWidth,
      height: image.naturalHeight,
    };
    const photos: ResizedPhoto[] = [];
    for (const maxEdge of maxEdges) {
      const size = fitWithin(original, maxEdge);
      photos.push({ ...size, blob: await drawAsJpeg(image, size) });
    }
    return { original, photos };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function drawAsJpeg(
  image: HTMLImageElement,
  { width, height }: { width: number; height: number },
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("画像を加工できません");
  // JPEG は透明を扱えず黒くなるため、白で塗っておく
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
  );
  // iPhone の Safari で、使い終わった分のメモリをすぐ解放する
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error("JPEG に変換できません");
  return blob;
}
