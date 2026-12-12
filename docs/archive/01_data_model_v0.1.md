# データモデル v0.1

> **このドキュメントの位置づけ**
> 写真版 cherry-pick アプリ（仮称：Album Pick / 名称は実装時に確定）のデータモデル定義。
> Claude Code に渡して、Drizzle ORM のスキーマ定義および Supabase マイグレーションの実装基盤として使用する。
>
> **想定する読み手と環境**
> - 作成者：個人開発者（システムエンジニア3年目、TypeScript / Next.js は新規学習）
> - 開発ツール：Claude Code（CLI）を Mac にインストールして利用
> - DB：Supabase（Postgres 15+）
> - ORM：Drizzle ORM
> - マイグレーション：Drizzle Kit + Supabase CLI のいずれか（実装時に決定）

---

## 1. 全体俯瞰

### 1.1 主要エンティティ

```
auth.users (Supabase 管理、変更不可)
   │
   └─ profiles (アプリ独自のユーザー情報)
        │
        ├─ repositories (アルバム)
        │     │
        │     ├─ repository_members (メンバーシップ + 招待状態)
        │     │
        │     ├─ sessions (手元の管理単位、ユーザー × アルバム)
        │     │     │
        │     │     └─ photos
        │     │
        │     └─ pull_requests
        │           │
        │           ├─ pull_request_photos
        │           │     │
        │           │     └─ photo_approvals (写真ごとの賛成)
        │           │
        │           └─ conflicts (コンフリクト記録)
        │
        └─ photos (写真の所有者、uploader)
```

### 1.2 設計の核となる方針

1. **写真は reference 管理**：copy ではなく、status カラムと各種タイムスタンプで状態を表す
2. **手元はユーザー × アルバム**：1人のユーザーが3つのアルバムに参加していたら、手元も3つ
3. **論理削除と物理削除の使い分け**：リポジトリは論理削除、写真はライフサイクル管理（status カラム）
4. **過去履歴は残す**：ピック・賛成記録は完了後も保持（採用率計算の根拠）
5. **採用率は都度計算**：キャッシュせず SQL クエリで集計

---

## 2. テーブル定義（SQL DDL）

### 2.1 拡張機能の有効化

```sql
-- UUID 自動生成のための拡張
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
```

### 2.2 ENUM 型の定義

```sql
-- メンバーシップの状態
CREATE TYPE member_status AS ENUM ('pending', 'active');

-- メンバーの役割
CREATE TYPE member_role AS ENUM ('owner', 'member');

-- 写真の処理状態
CREATE TYPE photo_status AS ENUM (
  'uploading',  -- R2 にアップロード中（署名URL発行済み、PUT 未完了）
  'processing', -- R2 アップロード完了、sharp 処理 / pHash 計算中
  'ready',      -- 利用可能（手元 or アルバム所属、ライフサイクルはタイムスタンプで判定）
  'failed'      -- 処理失敗
);

-- ピックの種類
CREATE TYPE pull_request_type AS ENUM ('add', 'remove');

-- ピックの状態
CREATE TYPE pull_request_status AS ENUM (
  'open',              -- 賛成募集中
  'mergeable',         -- 過半数達成、提案者のマージ待ち
  'merged',            -- 全写真がマージ完了
  'partially_merged',  -- 一部写真がマージ完了
  'conflict_pending',  -- マージ時にコンフリクト発生、提案者の解決待ち
  'closed'             -- 提案者が取り下げ
);

-- 写真の PR 内での状態
CREATE TYPE pr_photo_status AS ENUM (
  'pending',     -- 賛成募集中（個別写真）
  'mergeable',   -- 過半数達成、マージ可能
  'merged',      -- アルバムに統合済み
  'rejected'     -- コンフリクトで不採用、または提案者が個別に外した
);

-- コンフリクトの解決選択
CREATE TYPE conflict_resolution AS ENUM (
  'keep_existing',  -- 既存写真（A）を残す、新写真は手元に戻す
  'keep_new',       -- 新写真（B）を採用、既存写真をアルバムから外す
  'keep_both'       -- 両方ともアルバムに残す
);
```

### 2.3 profiles テーブル

```sql
CREATE TABLE profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE NOT NULL,           -- アプリ独自の識別子、招待で使う
  display_name TEXT,                       -- 任意、表示用
  avatar_url TEXT,                         -- GitHub / Google から取得、または独自設定
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT username_format CHECK (username ~ '^[a-z0-9_-]{3,30}$')
);

CREATE INDEX idx_profiles_username ON profiles(username);
```

**設計メモ**：
- `id` は `auth.users.id` と同じ UUID。Supabase Auth のトリガで auth.users 行作成と同時に profile 行を作る運用もあるが、本アプリは「初回ログイン時に username 設定画面に強制リダイレクトして手動作成」とする
- `username` の形式制約は調整可能（現状は英小文字・数字・ハイフン・アンダースコア、3〜30文字）
- 予約語（admin, api, root 等）は CHECK 制約より、アプリ側で個別チェックする方針

### 2.4 repositories テーブル

```sql
CREATE TABLE repositories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,                  -- 論理削除（復元可能）

  UNIQUE (owner_id, name),                  -- 同じユーザー内で同じ名前のアルバムは作れない
  CONSTRAINT name_length CHECK (char_length(name) BETWEEN 1 AND 100)
);

CREATE INDEX idx_repositories_owner_id ON repositories(owner_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_repositories_deleted_at ON repositories(deleted_at);
```

**設計メモ**：
- 論理削除：`deleted_at IS NULL` を「生きているレコード」と定義
- `default_branch_id` は不要（branch 概念を持たない設計）
- 1ユーザーあたり10アルバムの上限は CHECK 制約ではなくアプリ層でチェック（運用上の都合で変更しやすくする）

### 2.5 repository_members テーブル

```sql
CREATE TABLE repository_members (
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role member_role NOT NULL DEFAULT 'member',
  status member_status NOT NULL DEFAULT 'pending',
  invited_by UUID REFERENCES profiles(id),
  invited_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  joined_at TIMESTAMPTZ,                     -- 承諾した時刻、null なら未承諾
  left_at TIMESTAMPTZ,                       -- 退会した時刻、null なら在籍中

  PRIMARY KEY (repository_id, user_id)
);

CREATE INDEX idx_repository_members_user_id ON repository_members(user_id) WHERE left_at IS NULL;
CREATE INDEX idx_repository_members_repository_id ON repository_members(repository_id) WHERE left_at IS NULL AND status = 'active';
```

**設計メモ**：
- owner は repository 作成時に自動で `status='active', role='owner', joined_at=NOW()` で行追加
- 退会は `left_at` を設定（行は残す。賛成・ピックの参照を保つため）
- メンバー数のカウントは `WHERE status='active' AND left_at IS NULL` で集計

### 2.6 sessions テーブル

```sql
CREATE TABLE sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT,                                  -- 任意、ユーザーが後から命名可能
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sessions_repo_user ON sessions(repository_id, user_id);
```

**設計メモ**：
- 1セッション = 1回のアップロード操作。「20枚同時アップロード」したら 1 セッションに 20 枚の photos が紐づく
- `name` のデフォルトはアプリ側で「YYYY-MM-DD HH:mm のアップロード」のような自動生成、ユーザー編集可能
- セッションが空になった場合（含まれる写真が全て破棄された）、論理削除ではなく物理削除でも構わない（運用方針は実装時決定）

### 2.7 photos テーブル

```sql
CREATE TABLE photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- 所有・所属
  uploader_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
                                              -- session 経由でも辿れるが、クエリ簡略化のため冗長保持

  -- ストレージ参照
  storage_key TEXT NOT NULL,                  -- R2 のオブジェクトキー（元画像）
  thumbnail_key TEXT,                          -- R2 のサムネキー（400px）
  display_key TEXT,                            -- R2 の表示用キー（長辺1200px）

  -- メタ情報
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  file_size_bytes BIGINT NOT NULL,             -- 元画像のサイズ
  mime_type TEXT NOT NULL,
  original_filename TEXT,                       -- アップロード時のファイル名（表示用）
  perceptual_hash TEXT,                         -- 16文字 hex（dHash 64bit）

  -- 状態管理
  status photo_status NOT NULL DEFAULT 'uploading',

  -- ライフサイクル（タイムスタンプによる状態判定）
  uploaded_at TIMESTAMPTZ,                     -- R2 アップロード完了時刻
  processed_at TIMESTAMPTZ,                    -- sharp 処理完了時刻
  in_album_at TIMESTAMPTZ,                     -- アルバム入りした時刻（NULL なら手元 or 削除済み）
  removed_from_album_at TIMESTAMPTZ,           -- リバートでアルバムから外れた時刻
  archived_at TIMESTAMPTZ,                     -- 提案者が破棄した時刻

  -- リバート追跡
  removed_by_pull_request_id UUID,             -- どのリバートPRで削除されたか（後述の FK）

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_photos_session_id ON photos(session_id);
CREATE INDEX idx_photos_repository_id ON photos(repository_id);
CREATE INDEX idx_photos_uploader_id ON photos(uploader_id);
CREATE INDEX idx_photos_in_album ON photos(repository_id, in_album_at) WHERE in_album_at IS NOT NULL AND removed_from_album_at IS NULL;
CREATE INDEX idx_photos_perceptual_hash ON photos(repository_id, perceptual_hash) WHERE perceptual_hash IS NOT NULL;
```

**設計メモ：状態の判定ロジック**

| 物理状態 | 判定条件 |
|---|---|
| アップロード中 | `status = 'uploading'` |
| 処理中 | `status = 'processing'` |
| 手元（未採用） | `status = 'ready' AND in_album_at IS NULL AND archived_at IS NULL` |
| アルバム所属 | `status = 'ready' AND in_album_at IS NOT NULL AND removed_from_album_at IS NULL` |
| リバート済み | `status = 'ready' AND removed_from_album_at IS NOT NULL` |
| 破棄済み（提案者が手動破棄） | `status = 'ready' AND archived_at IS NOT NULL` |
| 失敗 | `status = 'failed'` |

**重要な制約**：
- リバート済み写真（`removed_from_album_at IS NOT NULL`）は類似スキャンの対象外（`idx_photos_perceptual_hash` の WHERE 句では除外していないので、アプリ層でフィルタ）
- リバートの一回性：`removed_from_album_at IS NOT NULL` の写真は二度とアルバムに戻せない（add PR の対象に選べない）

### 2.8 pull_requests テーブル

```sql
CREATE TABLE pull_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  type pull_request_type NOT NULL,
  status pull_request_status NOT NULL DEFAULT 'open',
  title TEXT NOT NULL,
  description TEXT,
  created_by UUID NOT NULL REFERENCES profiles(id),

  -- マージ実行記録
  merged_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,

  -- メンバー数スナップショット（採用判定の母数固定のため）
  member_count_at_creation INTEGER NOT NULL,
                                              -- ピック作成時のアクティブメンバー数（提案者除く）
                                              -- これを使って floor(N/2)+1 を計算

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT title_length CHECK (char_length(title) BETWEEN 1 AND 200)
);

CREATE INDEX idx_pull_requests_repository_status ON pull_requests(repository_id, status);
CREATE INDEX idx_pull_requests_created_by ON pull_requests(created_by);

-- リバート追跡の外部キー（後置：循環FKを避けるため）
ALTER TABLE photos ADD CONSTRAINT fk_removed_by_pr
  FOREIGN KEY (removed_by_pull_request_id) REFERENCES pull_requests(id) ON DELETE SET NULL;
```

**設計メモ**：
- `member_count_at_creation` で母数を固定 → メンバー追加・退会で過半数が変動しない
- 必要賛成数の計算：`floor(member_count_at_creation / 2) + 1`
  - メンバー2人グループ（提案者除く1人）→ floor(1/2)+1 = 1人
  - 3人グループ（除く2人）→ floor(2/2)+1 = 2人
  - 1人グループ（除く0人）→ floor(0/2)+1 = 1人 ← ただし提案者を除いた賛成者がいないので例外処理。アプリ側で「1人グループでは賛成者0でも提案者がマージ可能」と分岐
- `type='remove'` の PR は「アルバムから消したい写真」のリストを保持

### 2.9 pull_request_photos テーブル

```sql
CREATE TABLE pull_request_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pull_request_id UUID NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  photo_id UUID NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  status pr_photo_status NOT NULL DEFAULT 'pending',

  -- マージ実行記録
  merged_at TIMESTAMPTZ,                       -- この PR でアルバム入り or アルバム削除した時刻
  rejected_at TIMESTAMPTZ,                     -- コンフリクト不採用 or 提案者が外した時刻

  -- 表示順
  display_order INTEGER NOT NULL DEFAULT 0,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (pull_request_id, photo_id)
);

CREATE INDEX idx_pr_photos_pr_id ON pull_request_photos(pull_request_id);
CREATE INDEX idx_pr_photos_photo_id ON pull_request_photos(photo_id);
```

**設計メモ**：
- 同じ写真を複数の PR に含めることはできるが、`pull_request_id, photo_id` で UNIQUE
- `status` で写真ごとの状態を独立管理（パーシャル採用のため）

### 2.10 photo_approvals テーブル

```sql
CREATE TABLE photo_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pull_request_photo_id UUID NOT NULL REFERENCES pull_request_photos(id) ON DELETE CASCADE,
  approver_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  comment TEXT,                                -- 任意の賛成コメント
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (pull_request_photo_id, approver_id)  -- 同じ人が同じ写真に複数賛成は不可
);

CREATE INDEX idx_approvals_pr_photo_id ON photo_approvals(pull_request_photo_id);
CREATE INDEX idx_approvals_approver_id ON photo_approvals(approver_id);
```

**設計メモ**：
- 賛成取り消し = この行を DELETE
- 過半数判定：`SELECT COUNT(*) FROM photo_approvals WHERE pull_request_photo_id = ?`

### 2.11 conflicts テーブル

```sql
CREATE TABLE conflicts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pull_request_photo_id UUID NOT NULL REFERENCES pull_request_photos(id) ON DELETE CASCADE,
  existing_photo_id UUID NOT NULL REFERENCES photos(id),  -- アルバム既存写真（衝突相手）
  hamming_distance INTEGER NOT NULL,           -- pHash の距離（5以下なら類似と判定）

  -- 解決記録
  resolution conflict_resolution,
  resolved_by UUID REFERENCES profiles(id),
  resolved_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_conflicts_pr_photo_id ON conflicts(pull_request_photo_id);
```

**設計メモ**：
- 1つの PR 内写真が複数のアルバム既存写真と衝突する可能性 → 複数行作成
- 解決は提案者のみ可能（アプリ層でチェック）
- 「両方保持」「既存採用」「新採用」の3択

---

## 3. ライフサイクル定義

### 3.1 写真のライフサイクル

```mermaid
stateDiagram-v2
    [*] --> uploading: 署名URL発行
    uploading --> processing: R2 PUT 完了
    processing --> ready_handheld: sharp処理 + pHash計算完了
    processing --> failed: エラー
    ready_handheld --> ready_in_pr: PR に含めた
    ready_in_pr --> ready_handheld: PR から外した / PR closed
    ready_in_pr --> ready_in_album: マージ完了
    ready_in_album --> ready_removed: リバートPR でアルバム外
    ready_handheld --> archived: 手動破棄
    ready_in_pr --> ready_handheld: コンフリクト不採用で戻る
```

注：図中の `ready_handheld` `ready_in_album` 等は status カラムではなくタイムスタンプの組み合わせで表現。

### 3.2 PR のライフサイクル

```mermaid
stateDiagram-v2
    [*] --> open: ピック作成
    open --> mergeable: 全写真が過半数達成
    open --> closed: 提案者が取り下げ
    mergeable --> conflict_pending: マージ時に類似検出
    conflict_pending --> mergeable: 全コンフリクト解決
    mergeable --> merged: 提案者が全写真マージ
    mergeable --> partially_merged: 提案者が一部のみマージ + closed
    open --> partially_merged: 一部写真のみ mergeable → 提案者がそれだけマージ
    merged --> [*]
    partially_merged --> [*]
    closed --> [*]
```

---

## 4. 重要なクエリパターン

### 4.1 採用率の計算

採用率の定義（仕様健全性チェックで確定）：

| PR 内写真の状態 | 分母 | 分子 |
|---|---|---|
| `mergeable` 到達 → `merged` | ✅ | ✅ |
| `mergeable` 到達 → 提案者がマージしない（PR closed） | ✅ | ❌ |
| PR `closed` で `rejected` | ✅ | ❌ |
| コンフリクトで不採用側 | ✅ | ❌ |
| コンフリクトで採用 / 両方保持 | ✅ | ✅ |
| リバートでアルバム外に | ✅ | ✅（過去にアルバム入りした事実は変わらない） |
| まだ `pending` | ❌ | ❌ |

SQL クエリ例：

```sql
-- ユーザー <user_id> のアルバム <repo_id> での採用率
WITH user_pr_photos AS (
  SELECT prp.*
  FROM pull_request_photos prp
  JOIN pull_requests pr ON pr.id = prp.pull_request_id
  WHERE pr.created_by = $user_id
    AND pr.repository_id = $repo_id
    AND pr.type = 'add'           -- リバートPRは集計対象外
    AND prp.status != 'pending'   -- 決着がついたもののみ
)
SELECT
  COUNT(*) FILTER (WHERE status = 'merged') AS adopted,
  COUNT(*) AS total,
  CASE
    WHEN COUNT(*) = 0 THEN NULL
    ELSE COUNT(*) FILTER (WHERE status = 'merged')::FLOAT / COUNT(*)
  END AS adoption_rate
FROM user_pr_photos;
```

### 4.2 アルバムの現在の写真一覧

```sql
SELECT p.*
FROM photos p
WHERE p.repository_id = $repo_id
  AND p.in_album_at IS NOT NULL
  AND p.removed_from_album_at IS NULL
ORDER BY p.in_album_at DESC;
```

### 4.3 手元の写真一覧（ユーザー × アルバム）

```sql
SELECT p.*
FROM photos p
WHERE p.repository_id = $repo_id
  AND p.uploader_id = $user_id
  AND p.status = 'ready'
  AND p.in_album_at IS NULL
  AND p.archived_at IS NULL
  AND p.removed_from_album_at IS NULL  -- リバート済みは手元にも戻さない
ORDER BY p.created_at DESC;
```

### 4.4 PR の mergeable 判定

```sql
-- ある PR 内の photo について、過半数達成しているか
SELECT
  prp.id AS pr_photo_id,
  prp.status,
  COUNT(pa.id) AS approval_count,
  pr.member_count_at_creation,
  (COUNT(pa.id) >= FLOOR(pr.member_count_at_creation::FLOAT / 2) + 1) AS is_mergeable
FROM pull_request_photos prp
JOIN pull_requests pr ON pr.id = prp.pull_request_id
LEFT JOIN photo_approvals pa ON pa.pull_request_photo_id = prp.id
WHERE prp.id = $pr_photo_id
GROUP BY prp.id, prp.status, pr.member_count_at_creation;
```

### 4.5 類似写真の検出（マージ時）

```sql
-- マージ対象写真 $photo_id に類似する既存アルバム写真を検索
-- pHash の Hamming 距離は SQL では計算しづらいため、まず候補を絞ってアプリ層で計算
-- ここでは「pHash の最初の N 文字が一致」で粗くフィルタする方針例

SELECT p.*
FROM photos p
WHERE p.repository_id = $repo_id
  AND p.id != $photo_id
  AND p.in_album_at IS NOT NULL
  AND p.removed_from_album_at IS NULL
  AND p.perceptual_hash IS NOT NULL;

-- ↑ この結果をアプリ層で各々 hamming distance を計算してフィルタリング
-- もし将来的に重くなったら pg_bktree などの拡張を検討
```

---

## 5. Row Level Security (RLS) 方針

Supabase で必須となる RLS ポリシーの方針を記述。詳細はマイグレーション時に詰める。

### 5.1 一般原則

- すべてのテーブルで RLS を有効化
- ポリシーは「SELECT 用」「INSERT 用」「UPDATE 用」「DELETE 用」を分けて定義
- 認可の単位：「リポジトリのアクティブメンバーであるか」をベースとする

### 5.2 主要ポリシーの例

```sql
-- profiles: 全員 SELECT 可、本人のみ UPDATE 可
CREATE POLICY profiles_select_all ON profiles FOR SELECT USING (true);
CREATE POLICY profiles_update_own ON profiles FOR UPDATE USING (auth.uid() = id);

-- repositories: メンバーのみ SELECT、owner のみ UPDATE / DELETE
CREATE POLICY repositories_select_member ON repositories FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM repository_members
    WHERE repository_id = repositories.id
      AND user_id = auth.uid()
      AND status = 'active'
      AND left_at IS NULL
  )
);

-- photos: メンバーは「アルバム所属の写真」と「自分の手元」のみ SELECT
CREATE POLICY photos_select ON photos FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM repository_members
    WHERE repository_id = photos.repository_id
      AND user_id = auth.uid()
      AND status = 'active'
      AND left_at IS NULL
  )
  AND (
    photos.in_album_at IS NOT NULL  -- アルバム所属（メンバー全員可視）
    OR photos.uploader_id = auth.uid()  -- 自分の手元（本人のみ可視）
    OR EXISTS (                          -- PR に含まれていればメンバーに可視
      SELECT 1 FROM pull_request_photos prp
      JOIN pull_requests pr ON pr.id = prp.pull_request_id
      WHERE prp.photo_id = photos.id
        AND pr.repository_id = photos.repository_id
        AND pr.status IN ('open', 'mergeable', 'conflict_pending')
    )
  )
);
```

**設計メモ**：
- RLS は「セキュリティの最後の砦」として活用、アプリ層でも認可チェック実施
- 複雑な認可ロジックは Server Action / Route Handler 側に書き、RLS は最低限の保護にする方針

---

## 6. Drizzle ORM スキーマ表現の方針

Drizzle で書く時のディレクトリ構成案：

```
src/db/schema/
  profiles.ts
  repositories.ts
  repositoryMembers.ts
  sessions.ts
  photos.ts
  pullRequests.ts
  pullRequestPhotos.ts
  photoApprovals.ts
  conflicts.ts
  enums.ts
  index.ts        -- 全 export 集約
```

`enums.ts` の例（Claude Code が参考にする雛形）：

```typescript
import { pgEnum } from 'drizzle-orm/pg-core';

export const memberStatus = pgEnum('member_status', ['pending', 'active']);
export const memberRole = pgEnum('member_role', ['owner', 'member']);
export const photoStatus = pgEnum('photo_status', ['uploading', 'processing', 'ready', 'failed']);
export const pullRequestType = pgEnum('pull_request_type', ['add', 'remove']);
export const pullRequestStatus = pgEnum('pull_request_status', [
  'open',
  'mergeable',
  'merged',
  'partially_merged',
  'conflict_pending',
  'closed',
]);
export const prPhotoStatus = pgEnum('pr_photo_status', ['pending', 'mergeable', 'merged', 'rejected']);
export const conflictResolution = pgEnum('conflict_resolution', ['keep_existing', 'keep_new', 'keep_both']);
```

`profiles.ts` の例：

```typescript
import { pgTable, uuid, text, timestamp, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const profiles = pgTable(
  'profiles',
  {
    id: uuid('id').primaryKey().notNull(),
    username: text('username').notNull().unique(),
    displayName: text('display_name'),
    avatarUrl: text('avatar_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    usernameFormat: check('username_format', sql`${table.username} ~ '^[a-z0-9_-]{3,30}$'`),
  })
);
```

他テーブルも同様のパターンで作成。Claude Code への指示：「データモデル v0.1 を参照して Drizzle スキーマファイル一式を作成」と依頼すれば自動生成可能。

---

## 7. 未定・要検討事項

このデータモデル v0.1 に含まれていない / 不確実な要素：

| 項目 | 状態 | 対応予定 |
|---|---|---|
| EXIF 撮影日時の保存 | 含まれていない | v2 で検討（自動グルーピングを撮影日時ベースにする時） |
| 写真の caption | 仕様確定で「なし」 | 不要 |
| 通知履歴テーブル | 仕様確定で「なし」 | 不要 |
| 画像変換キャッシュ | 動的生成しない方針 | 不要 |
| 監査ログ | 含まれていない | v1 では作らない、必要なら別途追加 |
| アカウント削除フロー | `auth.users` の削除でカスケード削除されるが、R2 オブジェクトの削除は別途 | 実装時に詰める |

---

## 8. このドキュメントの後続作業

このデータモデル v0.1 が承認されたら、以下の順で次に進む：

1. **画面一覧 v0.1**：ルーティング・主要画面・画面遷移を整理
2. **API 設計書 v0.1**：エンドポイント一覧（Server Action / Route Handler の役割分担）
3. **プロジェクト初期設定書 v0.1**：
   - まっさらな Mac での前提
   - 必要なアカウント作成（Supabase, Cloudflare, Vercel, Google Cloud）
   - Claude Code のインストール手順
   - Next.js プロジェクト作成、ライブラリインストール
   - 環境変数定義
   - ディレクトリ構成
   - Drizzle 初期セットアップ

---

## 改訂履歴

| 版 | 日付 | 内容 |
|---|---|---|
| v0.1 | 2026-05-13 | 初版（ブレストで確定した仕様を反映） |
