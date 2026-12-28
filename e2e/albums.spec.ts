import { expect, type Page, test } from "@playwright/test";
import { callFunction, signIn } from "./testUser";

async function submitName(page: Page, name: string) {
  await page.getByLabel("アルバムの名前").fill(name);
  await page.getByRole("button", { name: "作る", exact: true }).click();
}

test("アルバムを作ると詳細が開き、一覧にも出る", async ({ page, context }) => {
  await signIn(context, "あおい");
  await page.goto("/albums");
  await expect(page.getByText("まだアルバムがありません")).toBeVisible();

  await page.getByRole("link", { name: "アルバムを作る" }).click();
  await submitName(page, "  沖縄旅行  ");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("沖縄旅行");
  await expect(page.getByText("メンバー（1人）")).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveText(["あおい"]);
  await expect(page.getByText("写真はまだありません")).toBeVisible();

  await page.getByRole("link", { name: "アルバム一覧" }).click();
  await page.getByRole("link", { name: "沖縄旅行 メンバー 1人" }).click();
  await expect(page).toHaveURL(/\/albums\/[0-9a-f-]{36}$/);

  // 続けて作るとき、前の名前が入力欄に残っていない
  await page.getByRole("link", { name: "アルバム一覧" }).click();
  await page.getByRole("link", { name: "アルバムを作る" }).click();
  await expect(page.getByLabel("アルバムの名前")).toHaveValue("");
});

test("作れない名前は理由を表示し、入力を残す", async ({ page, context }) => {
  const user = await signIn(context, "あおい");
  await callFunction(user, "create_album", { album_name: "沖縄旅行" });
  await page.goto("/albums/new");
  const error = page.locator("#name-error");
  const input = page.getByLabel("アルバムの名前");

  await submitName(page, "   ");
  await expect(error).toHaveText("1〜100文字で入力してください");

  await submitName(page, "沖縄旅行");
  await expect(error).toHaveText("同じ名前のアルバムがすでにあります");
  await expect(input).toHaveValue("沖縄旅行");

  await submitName(page, "あ".repeat(101));
  await expect(error).toHaveText("1〜100文字で入力してください");
  await expect(input).toHaveValue("あ".repeat(101));

  await submitName(page, "あ".repeat(100));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "あ".repeat(100),
  );
  // 長い名前でも、画面が横にはみ出さない
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("11個目は作れない", async ({ page, context }) => {
  const user = await signIn(context, "あおい");
  for (let i = 1; i <= 10; i++) {
    await callFunction(user, "create_album", { album_name: `アルバム${i}` });
  }
  await page.goto("/albums");
  await expect(page.getByRole("listitem")).toHaveCount(10);
  await expect(page.getByRole("listitem").first()).toContainText("アルバム10");

  await page.goto("/albums/new");
  await submitName(page, "アルバム11");
  await expect(page.locator("#name-error")).toHaveText(
    "作れるアルバムは10個までです",
  );
});

test("参加するまで見えず、参加すると見える", async ({ page, context }) => {
  const owner = await signIn(context, "あおい");
  const album_name = "沖縄旅行";
  const albumId = await callFunction(owner, "create_album", { album_name });
  const invite_token = await callFunction(owner, "issue_album_invite", {
    target_album_id: albumId,
  });

  const guest = await signIn(context, "はると");
  await page.goto(`/albums/${albumId}`);
  await expect(page.getByText("アルバムが見つかりません")).toBeVisible();
  await expect(page.getByText(album_name)).toHaveCount(0);
  await page.goto("/albums");
  await expect(page.getByText("まだアルバムがありません")).toBeVisible();

  await callFunction(guest, "accept_album_invite", { invite_token });
  await page.goto("/albums");
  await page.getByRole("link", { name: "沖縄旅行 メンバー 2人" }).click();
  await expect(page.getByRole("listitem")).toHaveText(["あおい", "はると"]);
});

test("存在しないアルバムは「見つかりません」になる", async ({
  page,
  context,
}) => {
  await signIn(context, "あおい");
  for (const id of [crypto.randomUUID(), "abc"]) {
    await page.goto(`/albums/${id}`);
    await expect(page.getByText("アルバムが見つかりません")).toBeVisible();
  }
});

test("未ログインならログイン画面に移り、元の画面を覚えている", async ({
  page,
}) => {
  const albumPath = `/albums/${crypto.randomUUID()}`;
  for (const [path, next] of [
    ["/albums", null],
    ["/albums/new", "/albums/new"],
    [albumPath, albumPath],
  ] as const) {
    await page.goto(path);
    await page.waitForURL(/\/login/);
    expect(new URL(page.url()).searchParams.get("next")).toBe(next);
    await expect(
      page.getByRole("button", { name: "Googleでログイン" }),
    ).toBeVisible();
  }
});

test("ログアウトすると、アルバムを開けなくなる", async ({ page, context }) => {
  await signIn(context, "あおい");
  await page.goto("/albums");
  await page.getByRole("button", { name: "ログアウト" }).click();
  await expect(page.getByRole("link", { name: "はじめる" })).toBeVisible();
  await page.goto("/albums");
  await page.waitForURL(/\/login/);
});
