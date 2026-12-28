import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { BackLink } from "@/components/BackLink";
import { getCurrentUser } from "@/lib/currentUser";
import { photoPath } from "@/lib/photoFiles";
import { createPhotoUrls, getMyPhotos } from "@/lib/photos";
import { DeletePhotoButton } from "./DeletePhotoButton";

export const metadata: Metadata = { title: "手元の写真 | PickPush" };

export default function MyPhotoPage({
  params,
}: PageProps<"/albums/[albumId]/photos/[photoId]">) {
  return (
    <main className="mx-auto min-h-dvh max-w-md px-6 py-8">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">読み込み中です…</p>
        }
      >
        <MyPhoto params={params} />
      </Suspense>
    </main>
  );
}

async function MyPhoto({
  params,
}: Pick<PageProps<"/albums/[albumId]/photos/[photoId]">, "params">) {
  const { albumId, photoId } = await params;
  const listPath = `/albums/${albumId}/photos`;
  const user = await getCurrentUser();
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`${listPath}/${photoId}`)}`);
  }
  const { photos } = await getMyPhotos(user.id);
  const photo = photos.find(
    ({ id, albumId: photoAlbumId }) =>
      id === photoId && photoAlbumId === albumId,
  );
  if (!photo) notFound();
  const [url] = await createPhotoUrls([photoPath(photo.id)]);

  return (
    <div className="space-y-6">
      <BackLink href={listPath}>手元の写真</BackLink>
      {/* biome-ignore lint/performance/noImgElement: 縮小済みで、期限付き URL のため最適化の対象にしない */}
      <img
        src={url}
        alt="手元の写真"
        width={photo.width}
        height={photo.height}
        className="h-auto w-full rounded-lg bg-muted"
      />
      <DeletePhotoButton photoId={photo.id} listPath={listPath} />
    </div>
  );
}
