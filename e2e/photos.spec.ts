import { expect, type Locator, type Page, test } from "@playwright/test";
import { addExif, CAMERA_NAME, createJpeg, jpegFile } from "./testPhoto";
import { abandonPhoto, callFunction, signIn, type TestUser } from "./testUser";

const createAlbum = (user: TestUser) =>
  callFunction(user, "create_album", { album_name: "沖縄旅行" });

const reservePhoto = (user: TestUser, albumId: string) =>
  callFunction(user, "create_photo", {
    target_album_id: albumId,
    photo_width: 1200,
    photo_height: 900,
  });

const picker = (page: Page) => page.locator("input[type=file]");
const thumbnails = (page: Page) =>
  page.getByRole("img", { name: /^手元の写真 \d+$/ });

const loadedSize = (image: Locator) =>
  image.evaluate(async (element: HTMLImageElement) => {
    await element.decode();
    return [element.naturalWidth, element.naturalHeight];
  });

test("写真を追加し、大きく表示して、消せる", async ({ page, context }) => {
  const user = await signIn(context, "あおい");
  const albumId = await createAlbum(user);
  await page.goto(`/albums/${albumId}`);
  await page.getByRole("link", { name: "手元の写真 0枚" }).click();
  await expect(page.getByText("0 / 100枚")).toBeVisible();

  const portrait = addExif(await createJpeg(page, 3000, 2000));
  expect(portrait.includes(CAMERA_NAME)).toBe(true);
  await picker(page).setInputFiles([
    jpegFile("small.jpg", await createJpeg(page, 300, 200)),
    jpegFile("portrait.jpg", portrait),
  ]);
  await expect(page.getByText("2枚を追加しました")).toBeVisible();
  await expect(thumbnails(page)).toHaveCount(2);
  await expect(page.getByText("2 / 100枚")).toBeVisible();
  // 新しい順に並び、撮影時の向きで縮小されている
  expect(await loadedSize(thumbnails(page).first())).toEqual([267, 400]);
  expect(await loadedSize(thumbnails(page).last())).toEqual([300, 200]);

  await thumbnails(page).first().click();
  const photo = page.getByRole("img", { name: "手元の写真", exact: true });
  await expect(photo).toBeVisible();
  expect(await loadedSize(photo)).toEqual([800, 1200]);
  const saved = await fetch((await photo.getAttribute("src")) ?? "");
  expect(Buffer.from(await saved.arrayBuffer()).includes(CAMERA_NAME)).toBe(
    false,
  );

  const deleteButton = page.getByRole("button", { name: "この写真を消す" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await deleteButton.click();
  await expect(photo).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await deleteButton.click();
  await expect(page).toHaveURL(`/albums/${albumId}/photos`);
  await expect(thumbnails(page)).toHaveCount(1);
  await expect(page.getByText("1 / 100枚")).toBeVisible();

  await page.getByRole("link", { name: "沖縄旅行" }).click();
  await expect(
    page.getByRole("link", { name: "手元の写真 1枚" }),
  ).toBeVisible();
});

test("一部が失敗しても、成功した分は残る", async ({ page, context }) => {
  const user = await signIn(context, "あおい");
  await page.goto(`/albums/${await createAlbum(user)}/photos`);
  await expect(page.getByText("0 / 100枚")).toBeVisible();

  await picker(page).setInputFiles([
    jpegFile("broken.jpg", Buffer.from("写真ではない")),
    jpegFile("good.jpg", await createJpeg(page, 300, 200)),
    jpegFile("huge.jpg", Buffer.alloc(20 * 1024 * 1024 + 1)),
  ]);
  await expect(page.getByText("1枚を追加しました")).toBeVisible();
  await expect(page.getByText("2枚を追加できませんでした")).toBeVisible();
  await expect(
    page.getByText("broken.jpg：この形式の写真は読み込めません"),
  ).toBeVisible();
  await expect(page.getByText("huge.jpg：20MBを超えています")).toBeVisible();
  await expect(thumbnails(page)).toHaveCount(1);
});

test("送信に失敗した写真は、上限の枚数を減らさない", async ({
  page,
  context,
}) => {
  const user = await signIn(context, "あおい");
  await page.goto(`/albums/${await createAlbum(user)}/photos`);
  await expect(page.getByText("0 / 100枚")).toBeVisible();
  const file = jpegFile("photo.jpg", await createJpeg(page, 300, 200));

  await page.route("**/thumbnail.jpg", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await picker(page).setInputFiles(file);
  await expect(page.getByText("photo.jpg：送信できませんでした")).toBeVisible();
  await expect(page.getByText("0 / 100枚")).toBeVisible();

  await page.unroute("**/thumbnail.jpg");
  await picker(page).setInputFiles(file);
  await expect(page.getByText("1枚を追加しました")).toBeVisible();
  await expect(page.getByText("追加できませんでした")).toHaveCount(0);
  await expect(page.getByText("1 / 100枚")).toBeVisible();
});

test("枚数の上限は、送る前に知らせる", async ({ page, context }) => {
  const user = await signIn(context, "あおい");
  const albumId = await createAlbum(user);
  for (let i = 0; i < 99; i++) await reservePhoto(user, albumId);
  await page.goto(`/albums/${albumId}/photos`);
  await expect(page.getByText("99 / 100枚")).toBeVisible();
  const jpeg = await createJpeg(page, 30, 20);
  const files = (count: number) =>
    Array.from({ length: count }, (_, i) => jpegFile(`${i}.jpg`, jpeg));

  await picker(page).setInputFiles(files(21));
  await expect(page.getByText("1回に追加できるのは20枚までです")).toBeVisible();
  await picker(page).setInputFiles(files(2));
  await expect(page.getByText("あと1枚まで追加できます")).toBeVisible();
  await expect(page.getByText("99 / 100枚")).toBeVisible();

  await picker(page).setInputFiles(files(1));
  await expect(page.getByText("100 / 100枚")).toBeVisible();
  await expect(picker(page)).toBeDisabled();
  await expect(page.getByText("上限の100枚に達しています")).toBeVisible();
});

test("途中で放置された写真は、画面を開くと片付く", async ({
  page,
  context,
}) => {
  const user = await signIn(context, "あおい");
  const albumId = await createAlbum(user);
  await abandonPhoto(await reservePhoto(user, albumId));
  // 別の端末でアップロード中の写真は消さない
  await reservePhoto(user, albumId);

  await page.goto(`/albums/${albumId}/photos`);
  await expect(page.getByText("1 / 100枚")).toBeVisible();
  await expect(thumbnails(page)).toHaveCount(0);
});

test("ほかのメンバーの手元は見られない", async ({ page, context }) => {
  const owner = await signIn(context, "あおい");
  const albumId = await createAlbum(owner);
  const invite_token = await callFunction(owner, "issue_album_invite", {
    target_album_id: albumId,
  });
  await page.goto(`/albums/${albumId}/photos`);
  await expect(page.getByText("0 / 100枚")).toBeVisible();
  await picker(page).setInputFiles(
    jpegFile("photo.jpg", await createJpeg(page, 300, 200)),
  );
  await thumbnails(page).first().click();
  await expect(page).toHaveURL(/\/photos\/[0-9a-f-]{36}$/);
  const photoUrl = page.url();

  const friend = await signIn(context, "はると");
  await callFunction(friend, "accept_album_invite", { invite_token });
  await page.goto(`/albums/${albumId}/photos`);
  await expect(page.getByText("0 / 100枚")).toBeVisible();
  await expect(thumbnails(page)).toHaveCount(0);
  await page.goto(photoUrl);
  await expect(page.getByText("見つかりません")).toBeVisible();

  await signIn(context, "他人");
  await page.goto(`/albums/${albumId}/photos`);
  await expect(page.getByText("アルバムが見つかりません")).toBeVisible();
});
