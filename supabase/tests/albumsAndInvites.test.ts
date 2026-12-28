import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase } from "./testDatabase";

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let owner: string;
let friend: string;
let stranger: string;

beforeAll(async () => {
  db = await createTestDatabase();
});

beforeEach(async () => {
  await db.admin.exec("truncate auth.users cascade");
  owner = await db.createUser("作成者");
  friend = await db.createUser("友人");
  stranger = await db.createUser("他人");
});

async function createAlbum(userId: string, name = "旅行") {
  const [row] = await db.as<{ id: string }>(
    userId,
    "select create_album($1) as id",
    [name],
  );
  return row.id;
}

async function issueInvite(userId: string, albumId: string) {
  const [row] = await db.as<{ token: string }>(
    userId,
    "select issue_album_invite($1) as token",
    [albumId],
  );
  return row.token;
}

async function acceptInvite(userId: string, token: string) {
  const [row] = await db.as<{ id: string | null }>(
    userId,
    "select accept_album_invite($1) as id",
    [token],
  );
  return row.id;
}

const tables = [
  "profiles",
  "albums",
  "album_members",
  "album_invites",
  "photos",
];

describe("プロフィール", () => {
  it("登録時に Google の名前で作られる", async () => {
    const rows = await db.as(owner, "select display_name from profiles");
    expect(rows).toEqual([{ display_name: "作成者" }]);
  });

  it.each([
    { name: null, expected: "名前未設定" },
    { name: "  ", expected: "名前未設定" },
    { name: "あ".repeat(60), expected: "あ".repeat(50) },
  ])("名前が使えない形でも登録は成功する（$expected）", async ({
    name,
    expected,
  }) => {
    const id = await db.createUser(name);
    const rows = await db.as(id, "select display_name from profiles");
    expect(rows).toEqual([{ display_name: expected }]);
  });

  it("導入前に登録済みのユーザーの分も作られる", async () => {
    const id = crypto.randomUUID();
    const existing = await createTestDatabase(
      `insert into auth.users values ('${id}', '{"full_name":"既存"}')`,
    );
    const rows = await existing.as(id, "select display_name from profiles");
    expect(rows).toEqual([{ display_name: "既存" }]);
  });
});

describe("アルバムの作成", () => {
  it("作成者がメンバーになる", async () => {
    const albumId = await createAlbum(owner);
    const rows = await db.as(
      owner,
      "select album_id, user_id from album_members",
    );
    expect(rows).toEqual([{ album_id: albumId, user_id: owner }]);
  });

  it("前後の空白を取り除く", async () => {
    await createAlbum(owner, "  旅行 ");
    expect(await db.as(owner, "select name from albums")).toEqual([
      { name: "旅行" },
    ]);
  });

  it.each([
    "",
    "   ",
    "あ".repeat(101),
  ])("不正な名前を拒否する", async (name) => {
    await expect(createAlbum(owner, name)).rejects.toThrow(/check constraint/);
  });

  it("同じ人は同じ名前で作れないが、別の人なら作れる", async () => {
    await createAlbum(owner);
    await expect(createAlbum(owner)).rejects.toThrow(/unique constraint/);
    await expect(createAlbum(friend)).resolves.toBeTruthy();
  });

  it("10個まで作れる", async () => {
    for (let i = 0; i < 10; i++) await createAlbum(owner, `アルバム${i}`);
    await expect(createAlbum(owner, "11個目")).rejects.toThrow(
      "album_limit_reached",
    );
  });
});

describe("招待", () => {
  it("リンクを知っている複数の人が参加できる", async () => {
    const albumId = await createAlbum(owner);
    const token = await issueInvite(owner, albumId);

    expect(await acceptInvite(friend, token)).toBe(albumId);
    expect(await acceptInvite(stranger, token)).toBe(albumId);
    expect(await db.as(friend, "select * from album_members")).toHaveLength(3);
  });

  it("同じ人が2回参加しても重複しない", async () => {
    const token = await issueInvite(owner, await createAlbum(owner));
    await acceptInvite(friend, token);
    await acceptInvite(friend, token);
    expect(await db.as(friend, "select * from album_members")).toHaveLength(2);
  });

  it("参加前にアルバム名と作成者を確認できる", async () => {
    const albumId = await createAlbum(owner);
    const token = await issueInvite(owner, albumId);
    const rows = await db.as(friend, "select * from get_album_invite($1)", [
      token,
    ]);
    expect(rows).toEqual([
      {
        album_id: albumId,
        album_name: "旅行",
        owner_name: "作成者",
        is_member: false,
      },
    ]);
  });

  it("期限は7日", async () => {
    await issueInvite(owner, await createAlbum(owner));
    const rows = await db.as(
      owner,
      "select expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days' as ok from album_invites",
    );
    expect(rows).toEqual([{ ok: true }]);
  });

  it.each([
    "期限切れ",
    "再発行",
    "無効化",
  ])("%sのリンクでは参加できない", async (reason) => {
    const albumId = await createAlbum(owner);
    const token = await issueInvite(owner, albumId);
    if (reason === "期限切れ") {
      await db.admin.exec("update album_invites set expires_at = now()");
    } else if (reason === "再発行") {
      await issueInvite(owner, albumId);
    } else {
      await db.as(owner, "select revoke_album_invite($1)", [albumId]);
    }

    expect(await acceptInvite(friend, token)).toBeNull();
    expect(
      await db.as(friend, "select * from get_album_invite($1)", [token]),
    ).toEqual([]);
    expect(await db.as(friend, "select * from albums")).toEqual([]);
  });

  it("作成者以外は発行も無効化もできない", async () => {
    const albumId = await createAlbum(owner);
    const token = await issueInvite(owner, albumId);
    await acceptInvite(friend, token);

    await expect(issueInvite(friend, albumId)).rejects.toThrow(
      "not_album_owner",
    );
    await db.as(friend, "select revoke_album_invite($1)", [albumId]);
    expect(await acceptInvite(stranger, token)).toBe(albumId);
  });
});

describe("権限", () => {
  it("メンバー以外には、アルバムもほかの人の情報も見えない", async () => {
    await issueInvite(owner, await createAlbum(owner));

    expect(await db.as(stranger, "select * from albums")).toEqual([]);
    expect(await db.as(stranger, "select * from album_members")).toEqual([]);
    expect(await db.as(stranger, "select * from album_invites")).toEqual([]);
    expect(await db.as(stranger, "select id from profiles")).toEqual([
      { id: stranger },
    ]);
  });

  it("メンバーは互いの名前を見られるが、招待リンクは作成者だけが見られる", async () => {
    const token = await issueInvite(owner, await createAlbum(owner));
    await acceptInvite(friend, token);

    expect(await db.as(friend, "select id from profiles")).toHaveLength(2);
    expect(await db.as(friend, "select * from album_invites")).toEqual([]);
    expect(await db.as(owner, "select * from album_invites")).toHaveLength(1);
  });

  it.each(tables)("%s を直接書き換えられない", async (table) => {
    const denied = /permission denied/;
    await expect(
      db.as(owner, `insert into ${table} default values`),
    ).rejects.toThrow(denied);
    await expect(db.as(owner, `delete from ${table}`)).rejects.toThrow(denied);
    const column =
      table === "profiles" || table === "albums" ? "id" : "album_id";
    await expect(
      db.as(owner, `update ${table} set ${column} = ${column}`),
    ).rejects.toThrow(denied);
  });

  it.each(tables)("未ログインでは %s を読めない", async (table) => {
    await expect(db.asAnonymous(`select * from ${table}`)).rejects.toThrow(
      /permission denied/,
    );
  });

  it.each([
    "create_album('x')",
    "issue_album_invite(gen_random_uuid())",
    "revoke_album_invite(gen_random_uuid())",
    "get_album_invite(gen_random_uuid())",
    "accept_album_invite(gen_random_uuid())",
    "create_photo(gen_random_uuid(), 1, 1)",
    "complete_photo(gen_random_uuid())",
    "delete_photo(gen_random_uuid())",
  ])("未ログインでは %s を実行できない", async (call) => {
    await expect(db.asAnonymous(`select ${call}`)).rejects.toThrow(
      /permission denied/,
    );
  });

  it("内部用の関数は、ログイン中でも直接実行できない", async () => {
    await expect(
      db.as(owner, "select private.create_profile($1, '{}')", [friend]),
    ).rejects.toThrow(/permission denied/);
  });

  it("public のすべてのテーブルで RLS が有効になっている", async () => {
    const { rows } = await db.admin.query(
      "select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity",
    );
    expect(rows).toEqual([]);
  });
});

it("アルバムを持つユーザーを消そうとしても、アルバムは消えない", async () => {
  await createAlbum(owner);
  await expect(
    db.admin.query("delete from auth.users where id = $1", [owner]),
  ).rejects.toThrow(/foreign key constraint/);
});
