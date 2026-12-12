import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/currentUser";
import { safeRedirectPath } from "@/lib/safeRedirectPath";
import { LoginPanel } from "./LoginPanel";

export const metadata: Metadata = { title: "ログイン | PickPush" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 px-6 py-12">
      <header className="space-y-2">
        <p className="text-sm font-medium text-muted-foreground">PickPush</p>
        <h1 className="text-2xl font-bold">ログイン</h1>
      </header>
      <Suspense fallback={<div className="h-12" />}>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function LoginContent({
  searchParams,
}: Pick<PageProps<"/login">, "searchParams">) {
  const params = await searchParams;
  const next = safeRedirectPath(params.next);
  if (await getCurrentUser()) redirect(next);

  return (
    <div className="space-y-4">
      {params.error && (
        <p role="alert" className="text-sm text-destructive">
          ログインできませんでした。もう一度お試しください。
        </p>
      )}
      <LoginPanel next={next} />
    </div>
  );
}
