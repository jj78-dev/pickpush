import { BackLink } from "@/components/BackLink";

export default function AlbumNotFound() {
  return (
    <main className="mx-auto min-h-dvh max-w-md space-y-6 px-6 py-8">
      <BackLink href="/albums">アルバム一覧</BackLink>
      <h1 className="text-2xl font-bold">アルバムが見つかりません</h1>
      <p className="text-sm text-muted-foreground">
        リンクが間違っているか、参加していないアルバムです。
      </p>
    </main>
  );
}
