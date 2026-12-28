import type { Page } from "@playwright/test";

/** 指定した大きさの JPEG を作る。 */
export async function createJpeg(page: Page, width: number, height: number) {
  const base64 = await page.evaluate(
    ([width, height]) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d")?.fillRect(0, 0, width / 2, height);
      return canvas.toDataURL("image/jpeg").split(",")[1];
    },
    [width, height],
  );
  return Buffer.from(base64, "base64");
}

export const CAMERA_NAME = "CAM";

/** スマホを縦に持って撮った写真と同じ「右に90度回して表示する」情報と、機種名を付ける。 */
export function addExif(jpeg: Buffer) {
  const exif = Buffer.from(
    "457869660000" + // Exif
      "4d4d002a00000008" + // TIFF の開始
      "0002" + // 項目は2つ
      "0110000200000004" + // 機種名 = CAM
      "43414d00" +
      "0112000300000001" + // 向き = 6
      "00060000" +
      "00000000",
    "hex",
  );
  const header = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  return Buffer.concat([jpeg.subarray(0, 2), header, exif, jpeg.subarray(2)]);
}

export const jpegFile = (name: string, buffer: Buffer) => ({
  name,
  mimeType: "image/jpeg",
  buffer,
});
