import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { BackLink } from "@/components/BackLink";
import { getCurrentUser } from "@/lib/currentUser";
import { CreateAlbumForm } from "./CreateAlbumForm";

export const metadata: Metadata = { title: "アルバムを作る | PickPush" };

export default function NewAlbumPage() {
  return (
    <main className="mx-auto min-h-dvh max-w-md space-y-6 px-6 py-8">
      <BackLink href="/albums">アルバム一覧</BackLink>
      <h1 className="text-2xl font-bold">アルバムを作る</h1>
      <Suspense>
        <NewAlbum />
      </Suspense>
    </main>
  );
}

async function NewAlbum() {
  if (!(await getCurrentUser())) redirect("/login?next=/albums/new");
  return <CreateAlbumForm />;
}
