import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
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
      <section className="space-y-2">
        <h1 className="text-2xl font-bold">アルバム</h1>
        <p className="text-sm text-muted-foreground">
          ログインできました。アルバムの作成機能は準備中です。
        </p>
      </section>
    </div>
  );
}
