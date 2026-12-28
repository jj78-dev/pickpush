import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { getCurrentUser } from "@/lib/currentUser";
import { getInvite } from "@/lib/invites";
import { JoinForm } from "./JoinForm";

export const metadata: Metadata = {
  title: "アルバムへの招待 | PickPush",
  robots: { index: false },
};

export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 px-6 py-12">
      <p className="text-sm font-medium text-muted-foreground">PickPush</p>
      <Suspense
        fallback={
          <p className="text-sm text-muted-foreground">読み込み中です…</p>
        }
      >
        <Invite params={params} />
      </Suspense>
    </main>
  );
}

async function Invite({
  params,
}: Pick<PageProps<"/invite/[token]">, "params">) {
  const { token } = await params;
  if (!(await getCurrentUser())) {
    redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);
  }

  const invite = await getInvite(token);
  if (!invite) {
    return (
      <div className="space-y-6">
        <div className="space-y-3">
          <h1 className="text-2xl font-bold">この招待リンクは使えません</h1>
          <p className="text-sm text-muted-foreground">
            招待した人に、新しいリンクを送ってもらってください。
          </p>
        </div>
        <Link
          href="/albums"
          className={buttonVariants({
            variant: "outline",
            className: "h-12 w-full text-base",
          })}
        >
          アルバム一覧へ
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <h1 className="text-2xl font-bold break-words">{invite.albumName}</h1>
        <p className="text-sm text-muted-foreground">
          {invite.isMember
            ? "このアルバムには、すでに参加しています。"
            : `${invite.ownerName}さんから、アルバムに招待されています。`}
        </p>
      </div>
      {invite.isMember ? (
        <Link
          href={`/albums/${invite.albumId}`}
          className={buttonVariants({ className: "h-12 w-full text-base" })}
        >
          アルバムを開く
        </Link>
      ) : (
        <JoinForm token={token} />
      )}
    </div>
  );
}
