import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

const steps = [
  { title: "選ぶ", description: "手元の写真から、残したい1枚を推薦します" },
  { title: "賛成する", description: "みんなで見て、いいと思ったら賛成します" },
  { title: "残す", description: "選ばれた写真だけがアルバムに入ります" },
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-10 px-6 py-12">
      <header className="space-y-3">
        <p className="text-sm font-medium text-muted-foreground">PickPush</p>
        <h1 className="text-3xl leading-snug font-bold">
          みんなで作る、
          <br />
          決定版アルバム
        </h1>
      </header>

      <ol className="space-y-6">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-4">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-medium text-primary-foreground">
              {index + 1}
            </span>
            <div className="space-y-1">
              <h2 className="font-semibold">{step.title}</h2>
              <p className="text-sm text-muted-foreground">
                {step.description}
              </p>
            </div>
          </li>
        ))}
      </ol>

      <Link
        href="/login"
        className={buttonVariants({ className: "h-12 w-full text-base" })}
      >
        はじめる
      </Link>
    </main>
  );
}
