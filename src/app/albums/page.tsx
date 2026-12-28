import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { listAlbums } from "@/lib/albums";
import { getCurrentUser } from "@/lib/currentUser";
import { signOut } from "./actions";

export const metadata: Metadata = { title: "アルバム | PickPush" };

export default function AlbumsPage() {
  return (
    <main className="mx-auto min-h-dvh max-w-md px-6 py-8">
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">読み込み中です…</p>
        }
      >
        <Albums />
      </Suspense>
    </main>
  );
}

async function Albums() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const albums = await listAlbums();

  return (
    <div className="space-y-8">
      <header className="flex items-center justify-between gap-4">
        <p className="truncate text-sm text-muted-foreground">
          {user.name}さん
        </p>
        <form action={signOut}>
          <Button type="submit" variant="outline">
            ログアウト
          </Button>
        </form>
      </header>

      <section className="space-y-4">
        <h1 className="text-2xl font-bold">アルバム</h1>
        {albums.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            まだアルバムがありません。最初の1冊を作りましょう。
          </p>
        ) : (
          <ul className="space-y-3">
            {albums.map((album) => (
              <li key={album.id}>
                <Link
                  href={`/albums/${album.id}`}
                  className="flex items-center gap-3 rounded-xl border p-4 transition-colors hover:bg-muted"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {album.name}
                    </span>
                    <span className="block text-sm text-muted-foreground">
                      メンバー {album.memberCount}人
                    </span>
                  </span>
                  <ChevronRight
                    aria-hidden
                    className="size-5 shrink-0 text-muted-foreground"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Link
        href="/albums/new"
        className={buttonVariants({ className: "h-12 w-full text-base" })}
      >
        アルバムを作る
      </Link>
    </div>
  );
}
