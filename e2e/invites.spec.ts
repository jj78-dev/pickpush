import { expect, type Page, test } from "@playwright/test";
import { callFunction, expireInvite, signIn, type TestUser } from "./testUser";

const UNUSABLE = "この招待リンクは使えません";

function createAlbum(user: TestUser) {
  return callFunction(user, "create_album", { album_name: "沖縄旅行" });
}

function issueInvite(user: TestUser, albumId: string) {
  return callFunction(user, "issue_album_invite", { target_album_id: albumId });
}

/** 共有とコピーの内容を記録する。shareable が false なら、共有画面のない環境にする。 */
async function recordSentLinks(page: Page, shareable: boolean) {
  const sent: { text: string; url: string }[] = [];
  await page.exposeFunction("recordSent", (text: string, url: string) => {
    sent.push({ text, url });
  });
  await page.addInitScript((shareable) => {
    const { recordSent } = window as unknown as {
      recordSent: (text: string, url: string) => Promise<void>;
    };
    Object.defineProperty(navigator, "share", {
      value: shareable
        ? (data: ShareData) => recordSent(data.text ?? "", data.url ?? "")
        : undefined,
    });
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (value: string) => {
          const [text, url] = value.split("\n");
          return recordSent(text, url);
        },
      },
    });
  }, shareable);
  return sent;
}

test("リンクを共有し、受け取った人が参加できる", async ({ page, context }) => {
  const owner = await signIn(context, "あおい");
  const albumId = await createAlbum(owner);
  const sent = await recordSentLinks(page, true);

  await page.goto(`/albums/${albumId}`);
  await page.getByRole("button", { name: "メンバーを招待" }).click();
  await expect(page.getByText(/招待リンクは .+ まで使えます/)).toBeVisible();
  await page.getByRole("button", { name: "招待リンクを共有する" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].text).toMatch(
    /^『沖縄旅行』のアルバムに招待します。リンクは\d+月\d+日 \d+:\d{2}まで有効です$/,
  );
  // LINE から標準ブラウザで開かせる
  expect(new URL(sent[0].url).searchParams.get("openExternalBrowser")).toBe(
    "1",
  );

  await signIn(context, "はると");
  await page.goto(sent[0].url);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("沖縄旅行");
  await expect(
    page.getByText("あおいさんから、アルバムに招待されています"),
  ).toBeVisible();
  await page.getByRole("button", { name: "参加する" }).click();
  await expect(page).toHaveURL(`/albums/${albumId}`);
  await expect(page.getByRole("listitem")).toHaveText(["あおい", "はると"]);
  // 招待できるのは作成者だけ
  await expect(page.getByRole("button", { name: /招待/ })).toHaveCount(0);

  await page.goto(sent[0].url);
  await expect(page.getByRole("button", { name: "参加する" })).toHaveCount(0);
  await page.getByRole("link", { name: "アルバムを開く" }).click();
  await expect(page).toHaveURL(`/albums/${albumId}`);
});

test("共有画面のない環境では、リンクをコピーできる", async ({
  page,
  context,
}) => {
  const owner = await signIn(context, "あおい");
  const albumId = await createAlbum(owner);
  const token = await issueInvite(owner, albumId);
  const sent = await recordSentLinks(page, false);

  await page.goto(`/albums/${albumId}`);
  await page.getByRole("button", { name: "招待リンクをコピー" }).click();
  await expect(page.getByText("コピーしました")).toBeVisible();
  expect(new URL(sent[0].url).pathname).toBe(`/invite/${token}`);
});

test("作り直しと無効化は、確認してから古いリンクを使えなくする", async ({
  page,
  context,
}) => {
  const owner = await signIn(context, "あおい");
  const albumId = await createAlbum(owner);
  const oldToken = await issueInvite(owner, albumId);
  const sent = await recordSentLinks(page, true);
  const share = page.getByRole("button", { name: "招待リンクを共有する" });
  await page.goto(`/albums/${albumId}`);

  // 確認で「キャンセル」を選ぶと、何も変わらない
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "作り直す" }).click();
  await share.click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].url).toContain(oldToken);

  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "作り直す" }).click();
  await expect(async () => {
    await share.click();
    expect(sent.at(-1)?.url).not.toContain(oldToken);
  }).toPass({ timeout: 5000 });
  const newUrl = sent.at(-1)?.url ?? "";
  await page.goto(`/invite/${oldToken}`);
  await expect(page.getByText(UNUSABLE)).toBeVisible();
  await page.goto(newUrl);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("沖縄旅行");

  await page.goto(`/albums/${albumId}`);
  await page.getByRole("button", { name: "無効にする" }).click();
  await expect(
    page.getByRole("button", { name: "メンバーを招待" }),
  ).toBeVisible();
  await page.goto(newUrl);
  await expect(page.getByText(UNUSABLE)).toBeVisible();
});

test("期限切れや間違ったリンクでは参加できない", async ({ page, context }) => {
  const owner = await signIn(context, "あおい");
  const albumId = await createAlbum(owner);
  const token = await issueInvite(owner, albumId);

  await signIn(context, "はると");
  await page.goto(`/invite/${token}`);
  const join = page.getByRole("button", { name: "参加する" });
  await expect(join).toBeVisible();

  // 画面を開いている間に期限が切れた場合
  await expireInvite(token);
  await join.click();
  await expect(
    page.getByText("この招待リンクは使えなくなりました"),
  ).toBeVisible();

  for (const value of [token, crypto.randomUUID(), "abc"]) {
    await page.goto(`/invite/${value}`);
    await expect(page.getByText(UNUSABLE)).toBeVisible();
  }
  await page.goto(`/albums/${albumId}`);
  await expect(page.getByText("アルバムが見つかりません")).toBeVisible();
});

test("期限が切れたら、作成者は新しいリンクを作れる", async ({
  page,
  context,
}) => {
  const owner = await signIn(context, "あおい");
  const albumId = await createAlbum(owner);
  await expireInvite(await issueInvite(owner, albumId));

  await page.goto(`/albums/${albumId}`);
  await page.getByRole("button", { name: "メンバーを招待" }).click();
  await expect(page.getByText(/招待リンクは .+ まで使えます/)).toBeVisible();
});

test("未ログインなら、アルバム名を見せずにログインへ移る", async ({
  page,
  context,
}) => {
  const owner = await signIn(context, "あおい");
  const token = await issueInvite(owner, await createAlbum(owner));
  await context.clearCookies();

  await page.goto(`/invite/${token}?openExternalBrowser=1`);
  await page.waitForURL(/\/login/);
  expect(new URL(page.url()).searchParams.get("next")).toBe(`/invite/${token}`);
  await expect(page.getByText("沖縄旅行")).toHaveCount(0);
});
