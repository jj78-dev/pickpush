# DB 設計

テーブルと権限の正しい定義は [`supabase/migrations/`](../supabase/migrations/) の SQL にある。ここには全体像と、SQL だけでは分からない判断の理由をまとめる。

## 全体像

```mermaid
erDiagram
  profiles ||--o{ albums : "作成する"
  profiles ||--o{ album_members : "参加する"
  albums ||--o{ album_members : "持つ"
  albums ||--o| album_invites : "発行中のリンク"

  profiles {
    uuid id PK "auth.users と同じ ID"
    text display_name "50文字まで"
    text avatar_url
  }
  albums {
    uuid id PK
    uuid owner_id FK
    text name "100文字まで。作成者ごとに重複不可"
  }
  album_members {
    uuid album_id PK, FK
    uuid user_id PK, FK
    timestamptz joined_at
  }
  album_invites {
    uuid album_id PK, FK
    uuid token "リンクに入る値"
    timestamptz expires_at "発行から7日"
  }
```

## 誰が何をできるか

| 対象 | 見られる人 | 変更の方法 |
|---|---|---|
| プロフィール | 本人と、同じアルバムのメンバー | 登録時に自動作成 |
| アルバム | メンバー | `create_album` |
| メンバー一覧 | 同じアルバムのメンバー | `create_album`、`accept_album_invite` |
| 招待リンク | 作成者 | `issue_album_invite`、`revoke_album_invite`（作成者だけ） |

未ログインの場合は、何も見られず、関数も実行できない。

## 判断の理由

**読み取りは RLS、書き込みは関数だけにする**
「アルバムを作り、作成者をメンバーに加える」のように、まとめて成功させたい処理がある。テーブルへの直接の書き込みを禁止すれば、ブラウザから規則を飛ばして書き換えられることもない。

**役割（owner / member）の列を持たない**
作成者は `albums.owner_id` で分かる。両方に持つと、食い違う可能性がある。

**招待リンクはアルバムごとに1つ**
再発行すると古いリンクが使えなくなる。複数を管理する画面が不要になり、「間違えて送ったら再発行する」だけで済む。

**招待リンクの値をハッシュ化しない**
作成者が後から同じリンクを表示できるようにするため。見られるのは作成者だけで、期限は7日、値は推測できないランダムな UUID。

**アルバムを持つユーザーは削除できない**
作成者を消すと、ほかのメンバーのアルバムまで消えてしまうため。アカウント削除の機能を作るときに、引き継ぎか削除かを決める。

## テスト

`supabase/tests/` で、マイグレーションを PGlite（Node.js の中で動く PostgreSQL）に適用し、権限と規則を確かめる。Docker が不要なので、手元でも GitHub Actions でも `npm run test` だけで動く。
