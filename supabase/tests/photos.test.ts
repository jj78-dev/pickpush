import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase } from "./testDatabase";

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let owner: string;
let friend: string;
let stranger: string;
let albumId: string;

beforeAll(async () => {
  db = await createTestDatabase();
});

beforeEach(async () => {
  await db.admin.exec(
    "truncate auth.users cascade; delete from storage.objects",
  );
  owner = await db.createUser("作成者");
  friend = await db.createUser("友人");
  stranger = await db.createUser("他人");
  albumId = await call(owner, "create_album('旅行')");
  const token = await call(owner, "issue_album_invite($1)", [albumId]);
  await call(friend, "accept_album_invite($1)", [token]);
});

async function call(userId: string, sql: string, params: unknown[] = []) {
  const [row] = await db.as<{ result: string }>(
    userId,
    `select ${sql} as result`,
    params,
  );
  return row.result;
}

const createPhoto = (userId: string, width = 1200, height = 900) =>
  call(userId, "create_photo($1, $2, $3)", [albumId, width, height]);
const completePhoto = (userId: string, photoId: string) =>
  call(userId, "complete_photo($1)", [photoId]);
const deletePhoto = (userId: string, photoId: string) =>
  call(userId, "delete_photo($1)", [photoId]);

const saveFile = (userId: string, name: string, bucket = "photos") =>
  db.as(
    userId,
    "insert into storage.objects (bucket_id, name) values ($1, $2)",
    [bucket, name],
  );
const listFiles = (userId: string) =>
  db.as<{ name: string }>(userId, "select name from storage.objects");
const deleteFiles = (userId: string) =>
  db.as(userId, "delete from storage.objects returning name");

async function uploadPhoto(userId: string) {
  const photoId = await createPhoto(userId);
  await saveFile(userId, `${photoId}/photo.jpg`);
  await saveFile(userId, `${photoId}/thumbnail.jpg`);
  await completePhoto(userId, photoId);
  return photoId;
}

const RLS_DENIED = /row-level security/;

describe("アップロード", () => {
  it("枠を確保し、2つのファイルを保存すると完了できる", async () => {
    const photoId = await createPhoto(friend);
    await saveFile(friend, `${photoId}/photo.jpg`);
    await expect(completePhoto(friend, photoId)).rejects.toThrow(
      /photo_files_missing/,
    );
    await saveFile(friend, `${photoId}/thumbnail.jpg`);
    await completePhoto(friend, photoId);

    expect(
      await db.as(
        friend,
        "select id, album_id, owner_id, uploaded_at is not null as done from photos",
      ),
    ).toEqual([
      { id: photoId, album_id: albumId, owner_id: friend, done: true },
    ]);
  });

  it("メンバーでなければ、枠を確保できない", async () => {
    await expect(createPhoto(stranger)).rejects.toThrow(/not_album_member/);
  });

  it.each([
    [0, 900],
    [1201, 900],
    [900, 0],
    [900, 1201],
  ])("大きさ %i×%i は登録できない", async (width, height) => {
    await expect(createPhoto(owner, width, height)).rejects.toThrow(
      /check constraint/,
    );
  });

  it("途中の枠も含めて、1人100枚まで", async () => {
    await db.admin.query(
      "insert into photos (album_id, owner_id, width, height) select $1, $2, 1, 1 from generate_series(1, 99)",
      [albumId, owner],
    );
    await createPhoto(owner);
    await expect(createPhoto(owner)).rejects.toThrow(/photo_limit_reached/);
    await createPhoto(friend);
  });

  it("ほかの人の写真は完了にできない", async () => {
    const photoId = await createPhoto(owner);
    await saveFile(owner, `${photoId}/photo.jpg`);
    await saveFile(owner, `${photoId}/thumbnail.jpg`);
    await completePhoto(friend, photoId);
    expect(await db.as(owner, "select uploaded_at from photos")).toEqual([
      { uploaded_at: null },
    ]);
  });
});

describe("ファイルの保存", () => {
  it("確保した枠の、決まった名前にしか保存できない", async () => {
    const photoId = await createPhoto(owner);
    for (const name of [
      "photo.jpg",
      `${photoId}/other.jpg`,
      `${photoId}/photo.jpg/x`,
      `${crypto.randomUUID()}/photo.jpg`,
    ]) {
      await expect(saveFile(owner, name)).rejects.toThrow(RLS_DENIED);
    }
  });

  it("ほかの人の枠と、別のバケットには保存できない", async () => {
    const name = `${await createPhoto(owner)}/photo.jpg`;
    await expect(saveFile(friend, name)).rejects.toThrow(RLS_DENIED);
    await db.admin.query(
      "insert into storage.buckets (id, name) values ('other', 'other') on conflict do nothing",
    );
    await expect(saveFile(owner, name, "other")).rejects.toThrow(RLS_DENIED);
  });

  it("完了した写真のファイルは、追加も差し替えもできない", async () => {
    const photoId = await uploadPhoto(owner);
    expect(
      await db.as(owner, "update storage.objects set name = 'x' returning id"),
    ).toEqual([]);
    await db.admin.query("delete from storage.objects where name = $1", [
      `${photoId}/photo.jpg`,
    ]);
    await expect(saveFile(owner, `${photoId}/photo.jpg`)).rejects.toThrow(
      RLS_DENIED,
    );
  });

  it("保存場所は非公開で、JPEG を2MBまで受け付ける", async () => {
    const { rows } = await db.admin.query(
      "select public, file_size_limit::int, allowed_mime_types from storage.buckets where id = 'photos'",
    );
    expect(rows).toEqual([
      {
        public: false,
        file_size_limit: 2097152,
        allowed_mime_types: ["image/jpeg"],
      },
    ]);
  });
});

describe("手元の写真は本人だけのもの", () => {
  it("同じアルバムのメンバーにも、記録とファイルが見えず、消せない", async () => {
    const photoId = await uploadPhoto(owner);
    for (const userId of [friend, stranger]) {
      expect(await db.as(userId, "select * from photos")).toEqual([]);
      expect(await listFiles(userId)).toEqual([]);
      expect(await deleteFiles(userId)).toEqual([]);
      await deletePhoto(userId, photoId);
    }
    expect(await db.as(owner, "select id from photos")).toEqual([
      { id: photoId },
    ]);
    expect(await listFiles(owner)).toHaveLength(2);
  });

  it("写真を見られるようになった人でも、ファイルの保存と削除はできない", async () => {
    const reservedId = await createPhoto(owner);
    await uploadPhoto(owner);
    // ピックした写真をメンバーに公開したときと同じ状態にする
    await db.admin.exec(
      "create policy shared on public.photos for select to authenticated using (true)",
    );
    try {
      expect(await listFiles(friend)).toHaveLength(2);
      await expect(saveFile(friend, `${reservedId}/photo.jpg`)).rejects.toThrow(
        RLS_DENIED,
      );
      expect(await deleteFiles(friend)).toEqual([]);
    } finally {
      await db.admin.exec("drop policy shared on public.photos");
    }
  });

  it("未ログインでは、ファイルを見られず、保存もできない", async () => {
    const photoId = await uploadPhoto(owner);
    expect(await db.asAnonymous("select * from storage.objects")).toEqual([]);
    await expect(
      db.asAnonymous(
        "insert into storage.objects (bucket_id, name) values ('photos', $1)",
        [`${photoId}/x.jpg`],
      ),
    ).rejects.toThrow(RLS_DENIED);
  });
});

describe("削除", () => {
  it("ファイルを消した後にだけ、記録を消せる", async () => {
    const photoId = await uploadPhoto(owner);
    await expect(deletePhoto(owner, photoId)).rejects.toThrow(
      /photo_files_remaining/,
    );
    expect(await deleteFiles(owner)).toHaveLength(2);
    await deletePhoto(owner, photoId);
    expect(await db.as(owner, "select * from photos")).toEqual([]);
  });

  it("写真があるアルバムは、記録だけが先に消えることはない", async () => {
    await uploadPhoto(owner);
    await expect(
      db.admin.query("delete from albums where id = $1", [albumId]),
    ).rejects.toThrow(/foreign key constraint/);
  });
});
