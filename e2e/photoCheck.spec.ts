import { expect, type Page, test } from "@playwright/test";

/** 指定した大きさの JPEG を作る。 */
async function createJpeg(page: Page, width: number, height: number) {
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

/** スマホを縦に持って撮った写真と同じ、「右に90度回して表示する」付加情報と、機種名を付ける。 */
function addExif(jpeg: Buffer) {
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

test("写真を正しい向きで縮小し、付加情報を取り除く", async ({ page }) => {
  await page.goto("/photo-check");
  const jpeg = addExif(await createJpeg(page, 3000, 2000));
  expect(jpeg.includes("Exif")).toBe(true);

  await page.getByLabel("選び方A").setInputFiles([
    { name: "rotated.jpg", mimeType: "image/jpeg", buffer: jpeg },
    { name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") },
  ]);
  const results = page.getByRole("listitem");
  await expect(results).toHaveCount(2);
  await expect(results.first()).toContainText("元の大きさ 2000×3000");
  await expect(results.first()).toContainText("保存用 800×1200");
  await expect(results.first()).toContainText("サムネイル 267×400");
  await expect(results.first()).toContainText(
    "位置情報・機種名 元：あり → 縮小後：なし",
  );
  await expect(results.last()).toContainText("失敗：");
});
