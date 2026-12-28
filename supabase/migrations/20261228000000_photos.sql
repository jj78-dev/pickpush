-- 写真の記録と保存場所
--
-- 方針
--   * 先に create_photo で枠を確保し、確保した枠にだけファイルを保存できる
--   * 枠はファイルがそろっていなくても上限に数え、上限をすり抜けられないようにする
--   * ファイルは「写真のID/photo.jpg」と「写真のID/thumbnail.jpg」の2つ

create table public.photos (
  id uuid primary key default gen_random_uuid(),
  -- 記録だけが消えてファイルが残るのを防ぐため、連動して消さない
  album_id uuid not null references public.albums (id) on delete restrict,
  owner_id uuid not null references public.profiles (id) on delete restrict,
  width integer not null check (width between 1 and 1200),
  height integer not null check (height between 1 and 1200),
  created_at timestamptz not null default now(),
  -- 2つのファイルがそろった日時。null の間はアップロードの途中
  uploaded_at timestamptz
);

create index photos_owner_id_album_id_idx on public.photos (owner_id, album_id);
create index photos_album_id_idx on public.photos (album_id);

alter table public.photos enable row level security;
revoke all on public.photos from anon, authenticated;
grant select on public.photos to authenticated;

create policy "本人だけが見られる"
  on public.photos for select to authenticated
  using (owner_id = (select auth.uid()));

-- ============================================================
-- ファイルの保存場所
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 2 * 1024 * 1024, array['image/jpeg']);

create policy "photos: 写真を見られる人が、ファイルも見られる"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'photos'
    and exists (
      select 1 from public.photos
      where objects.name in (photos.id || '/photo.jpg', photos.id || '/thumbnail.jpg')
    )
  );

create policy "photos: 本人が確保した枠にだけ保存できる"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'photos'
    and exists (
      select 1 from public.photos
      where photos.owner_id = (select auth.uid())
        and photos.uploaded_at is null
        and objects.name in (photos.id || '/photo.jpg', photos.id || '/thumbnail.jpg')
    )
  );

create policy "photos: 本人だけが消せる"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'photos'
    and exists (
      select 1 from public.photos
      where photos.owner_id = (select auth.uid())
        and objects.name in (photos.id || '/photo.jpg', photos.id || '/thumbnail.jpg')
    )
  );

-- ============================================================
-- 書き込み用の関数
-- ============================================================

-- 写真1枚分の枠を確保し、写真の ID を返す
create function public.create_photo(target_album_id uuid, photo_width integer, photo_height integer)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  new_photo_id uuid;
begin
  if not private.is_album_member(target_album_id) then
    raise exception 'not_album_member';
  end if;

  -- 同時にアップロードしても上限を超えないよう、本人の行を確保してから数える
  perform 1 from public.profiles where id = current_user_id for update;

  if (select count(*) from public.photos where owner_id = current_user_id) >= 100 then
    raise exception 'photo_limit_reached';
  end if;

  insert into public.photos (album_id, owner_id, width, height)
  values (target_album_id, current_user_id, photo_width, photo_height)
  returning id into new_photo_id;

  return new_photo_id;
end;
$$;

-- 2つのファイルがそろったことを確かめ、アップロードを完了にする
create function public.complete_photo(target_photo_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (
    select count(*) from storage.objects
    where bucket_id = 'photos'
      and name in (target_photo_id || '/photo.jpg', target_photo_id || '/thumbnail.jpg')
  ) < 2 then
    raise exception 'photo_files_missing';
  end if;

  update public.photos set uploaded_at = now()
  where id = target_photo_id and owner_id = auth.uid() and uploaded_at is null;
end;
$$;

-- 写真の記録を消す。ファイルが取り残されないよう、先にファイルを消しておく必要がある
create function public.delete_photo(target_photo_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.photos
    where id = target_photo_id and owner_id = auth.uid()
  ) then
    return;
  end if;

  if exists (
    select 1 from storage.objects
    where bucket_id = 'photos'
      and name in (target_photo_id || '/photo.jpg', target_photo_id || '/thumbnail.jpg')
  ) then
    raise exception 'photo_files_remaining';
  end if;

  delete from public.photos where id = target_photo_id;
end;
$$;

revoke all on function
  public.create_photo(uuid, integer, integer),
  public.complete_photo(uuid),
  public.delete_photo(uuid)
from public, anon;

grant execute on function
  public.create_photo(uuid, integer, integer),
  public.complete_photo(uuid),
  public.delete_photo(uuid)
to authenticated;
