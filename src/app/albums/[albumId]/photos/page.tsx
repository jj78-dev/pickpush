import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { BackLink } from "@/components/BackLink";
import { MAX_PHOTOS_PER_USER } from "@/domain/photoLimits";
import { getAlbum } from "@/lib/albums";
import { getCurrentUser } from "@/lib/currentUser";
import { thumbnailPath } from "@/lib/photoFiles";
import { createPhotoUrls, getMyPhotos } from "@/lib/photos";
import { PhotoUploader } from "./PhotoUploader";

export const metadata: Metadata = { title: "手元の写真 | PickPush" };

export default function MyPhotosPage({
  params,
}: PageProps<"/albums/[albumId]/photos">) {
  return (
    <main className="mx-auto min-h-dvh max-w-md px-6 py-8">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">読み込み中です…</p>
        }
      >
        <MyPhotos params={params} />
      </Suspense>
    </main>
  );
}

async function MyPhotos({
  params,
}: Pick<PageProps<"/albums/[albumId]/photos">, "params">) {
  const { albumId } = await params;
  const user = await getCurrentUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/albums/${albumId}/photos`)}`);
  }
  const [album, mine] = await Promise.all([
    getAlbum(albumId),
    getMyPhotos(user.id),
  ]);
  if (!album) notFound();

  const photos = mine.photos.filter((photo) => photo.albumId === albumId);
  const urls = await createPhotoUrls(photos.map(({ id }) => thumbnailPath(id)));

  return (
    <div className="space-y-6">
      <BackLink href={`/albums/${albumId}`}>
        <span className="max-w-64 truncate">{album.name}</span>
      </BackLink>
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">手元の写真</h1>
        <p className="text-sm text-muted-foreground">
          ここの写真は、あなただけが見られます。
        </p>
      </div>
      <PhotoUploader
        albumId={albumId}
        usedCount={mine.usedCount}
        abandonedIds={mine.abandonedIds}
      />
      {photos.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">
          写真はまだありません
        </p>
      ) : (
        <ul className="grid grid-cols-3 gap-1">
          {photos.map((photo, index) => (
            <li key={photo.id}>
              <Link href={`/albums/${albumId}/photos/${photo.id}`}>
                {/* biome-ignore lint/performance/noImgElement: 縮小済みで、期限付き URL のため最適化の対象にしない */}
                <img
                  src={urls[index]}
                  alt={`手元の写真 ${index + 1}`}
                  loading="lazy"
                  className="aspect-square w-full rounded-sm bg-muted object-cover"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">
        すべてのアルバムを合わせて {mine.usedCount} / {MAX_PHOTOS_PER_USER}枚
      </p>
    </div>
  );
}
