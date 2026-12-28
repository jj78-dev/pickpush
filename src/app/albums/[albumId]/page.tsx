import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { BackLink } from "@/components/BackLink";
import { getAlbum } from "@/lib/albums";
import { getCurrentUser } from "@/lib/currentUser";
import { InvitePanel } from "./InvitePanel";

export const metadata: Metadata = { title: "アルバム | PickPush" };

const dateTimeFormat = new Intl.DateTimeFormat("ja-JP", {
  month: "long",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Tokyo",
});

export default function AlbumPage({ params }: PageProps<"/albums/[albumId]">) {
  return (
    <main className="mx-auto min-h-dvh max-w-md space-y-6 px-6 py-8">
      <BackLink href="/albums">アルバム一覧</BackLink>
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">読み込み中です…</p>
        }
      >
        <Album params={params} />
      </Suspense>
    </main>
  );
}

async function Album({
  params,
}: Pick<PageProps<"/albums/[albumId]">, "params">) {
  const { albumId } = await params;
  const user = await getCurrentUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/albums/${albumId}`)}`);
  }
  const album = await getAlbum(albumId);
  if (!album) notFound();

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold break-words">{album.name}</h1>

      <section className="space-y-3">
        <h2 className="font-semibold">メンバー（{album.members.length}人）</h2>
        <ul className="flex flex-wrap gap-2">
          {album.members.map((member) => (
            <li
              key={member.id}
              className="max-w-full truncate rounded-full bg-muted px-3 py-1 text-sm"
            >
              {member.name}
            </li>
          ))}
        </ul>
        {user.id === album.ownerId && (
          <InvitePanel
            // リンクが変わったら「コピーしました」などの表示を消す
            key={album.invite?.token}
            albumId={albumId}
            albumName={album.name}
            invite={
              album.invite && {
                token: album.invite.token,
                expiresAtText: dateTimeFormat.format(
                  new Date(album.invite.expiresAt),
                ),
              }
            }
          />
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">写真</h2>
        <p className="rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">
          写真はまだありません
        </p>
      </section>
    </div>
  );
}
