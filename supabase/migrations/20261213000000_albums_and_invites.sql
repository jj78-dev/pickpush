-- アルバム、メンバー、招待リンク
--
-- 方針
--   * 読み取りは RLS で、書き込みは関数だけで許可する
--   * 関数は search_path を空にし、参照先のすり替えを防ぐ

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ============================================================
-- テーブル
-- ============================================================

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 50),
  avatar_url text,
  created_at timestamptz not null default now()
);

create table public.albums (
  id uuid primary key default gen_random_uuid(),
  -- 作成者を消しても、みんなのアルバムが巻き添えで消えないようにする
  owner_id uuid not null references public.profiles (id) on delete restrict,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (owner_id, name)
);

-- 作成者もメンバーとして登録する。作成者かどうかは albums.owner_id で判断する
create table public.album_members (
  album_id uuid not null references public.albums (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (album_id, user_id)
);

create index album_members_user_id_idx on public.album_members (user_id);

-- 有効な招待リンクは1つのアルバムにつき1つ。再発行すると古いリンクは使えなくなる
create table public.album_invites (
  album_id uuid primary key references public.albums (id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  expires_at timestamptz not null
);

-- ============================================================
-- 権限の判定
-- ============================================================

-- album_members の RLS から自分自身を参照すると無限に繰り返すため、関数で判定する
create function private.is_album_member(target_album_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.album_members
    where album_id = target_album_id and user_id = (select auth.uid())
  );
$$;

create function private.shares_album_with(target_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.album_members mine
    join public.album_members theirs on theirs.album_id = mine.album_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = target_user_id
  );
$$;

revoke all on all functions in schema private from public;
grant execute on function private.is_album_member(uuid) to authenticated;
grant execute on function private.shares_album_with(uuid) to authenticated;

-- ============================================================
-- 読み取りの権限（RLS）
-- ============================================================

alter table public.profiles enable row level security;
alter table public.albums enable row level security;
alter table public.album_members enable row level security;
alter table public.album_invites enable row level security;

revoke all on public.profiles, public.albums, public.album_members, public.album_invites
  from anon, authenticated;
grant select on public.profiles, public.albums, public.album_members, public.album_invites
  to authenticated;

create policy "本人と、同じアルバムのメンバーが見られる"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.shares_album_with(id));

create policy "メンバーが見られる"
  on public.albums for select to authenticated
  using (private.is_album_member(id));

create policy "同じアルバムのメンバーが見られる"
  on public.album_members for select to authenticated
  using (private.is_album_member(album_id));

create policy "作成者だけが見られる"
  on public.album_invites for select to authenticated
  using (
    exists (
      select 1 from public.albums
      where albums.id = album_invites.album_id
        and albums.owner_id = (select auth.uid())
    )
  );

-- ============================================================
-- 登録時にプロフィールを作る
-- ============================================================

create function private.create_profile(user_id uuid, metadata jsonb)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.profiles (id, display_name, avatar_url)
  values (
    user_id,
    coalesce(
      nullif(left(btrim(coalesce(metadata ->> 'full_name', metadata ->> 'name')), 50), ''),
      '名前未設定'
    ),
    case when metadata ->> 'avatar_url' like 'https://%' then metadata ->> 'avatar_url' end
  )
  on conflict (id) do nothing;
$$;

create function private.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.create_profile(new.id, new.raw_user_meta_data);
  return new;
end;
$$;

revoke all on function private.create_profile(uuid, jsonb) from public;
revoke all on function private.handle_new_user() from public;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- すでにログインしたことのあるユーザーの分を作る
select private.create_profile(id, raw_user_meta_data) from auth.users;

-- ============================================================
-- 書き込み用の関数
-- ============================================================

-- アルバムを作り、作成者をメンバーに加える
create function public.create_album(album_name text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  new_album_id uuid;
begin
  -- 同時に作成しても上限を超えないよう、本人の行を確保してから数える
  perform 1 from public.profiles where id = current_user_id for update;

  if (select count(*) from public.albums where owner_id = current_user_id) >= 10 then
    raise exception 'album_limit_reached';
  end if;

  insert into public.albums (owner_id, name)
  values (current_user_id, btrim(album_name))
  returning id into new_album_id;

  insert into public.album_members (album_id, user_id)
  values (new_album_id, current_user_id);

  return new_album_id;
end;
$$;

-- 招待リンクを発行する。すでにあれば、古いリンクを無効にして作り直す
create function public.issue_album_invite(target_album_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  new_token uuid;
begin
  if not exists (
    select 1 from public.albums
    where id = target_album_id and owner_id = auth.uid()
  ) then
    raise exception 'not_album_owner';
  end if;

  insert into public.album_invites (album_id, expires_at)
  values (target_album_id, now() + interval '7 days')
  on conflict (album_id) do update
    set token = gen_random_uuid(), expires_at = excluded.expires_at
  returning token into new_token;

  return new_token;
end;
$$;

-- 招待リンクを無効にする
create function public.revoke_album_invite(target_album_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  delete from public.album_invites
  using public.albums
  where album_invites.album_id = target_album_id
    and albums.id = album_invites.album_id
    and albums.owner_id = auth.uid();
$$;

-- 参加する前に、招待の内容を確認する。無効なリンクなら何も返さない
create function public.get_album_invite(invite_token uuid)
returns table (album_id uuid, album_name text, owner_name text, is_member boolean)
language sql stable security definer set search_path = ''
as $$
  select albums.id, albums.name, profiles.display_name, private.is_album_member(albums.id)
  from public.album_invites
  join public.albums on albums.id = album_invites.album_id
  join public.profiles on profiles.id = albums.owner_id
  where album_invites.token = invite_token and album_invites.expires_at > now();
$$;

-- 招待を受けて参加し、アルバムの ID を返す。無効なリンクなら null を返す
create function public.accept_album_invite(invite_token uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target_album_id uuid;
begin
  select album_id into target_album_id
  from public.album_invites
  where token = invite_token and expires_at > now();

  if target_album_id is not null then
    insert into public.album_members (album_id, user_id)
    values (target_album_id, auth.uid())
    on conflict do nothing;
  end if;

  return target_album_id;
end;
$$;

revoke all on function
  public.create_album(text),
  public.issue_album_invite(uuid),
  public.revoke_album_invite(uuid),
  public.get_album_invite(uuid),
  public.accept_album_invite(uuid)
from public, anon;

grant execute on function
  public.create_album(text),
  public.issue_album_invite(uuid),
  public.revoke_album_invite(uuid),
  public.get_album_invite(uuid),
  public.accept_album_invite(uuid)
to authenticated;
