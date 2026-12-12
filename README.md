# PickPush

**みんなで作る、決定版アルバム**

手元の写真から残したいものを推薦し、メンバーの過半数の賛成を得た写真だけがアルバムに入る、共同編集アプリです。Git の cherry-pick とレビューの流れを、写真のアルバム作りに応用しています。

> 現在開発中です。計画は[要件定義書](docs/00_requirements_v0.2.md)にあります。

## 技術スタック

Next.js / TypeScript / Tailwind CSS / shadcn/ui / Supabase/ Vercel / Biome / Vitest / GitHub Actions

選定理由は[要件定義書のセクション5](docs/00_requirements_v0.2.md#5-技術スタック)にまとめています。

## ローカルでの起動

Node.js 24 が必要です。

```bash
npm install
cp .env.example .env.local  # Supabase の値を記入する
npm run dev
```

http://localhost:3000 を開きます。検査・型・テスト・ビルドは `npm run check` でまとめて実行できます。

## 開発の進め方

Claude Code を使った AI駆動開発で進めています。AI への指示と規約は [CLAUDE.md](CLAUDE.md) にあります。
