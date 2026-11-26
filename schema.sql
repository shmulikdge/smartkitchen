-- KitchenSmart cloud schema. Safe to run more than once in the Supabase SQL editor.

-- 1) All app data (fridge/pantry items, devices, shopping list, recipes, history, settings)
--    is stored as one JSON document per signed-in user.
create table if not exists public.kitchen_state (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  state      jsonb not null,
  device_id  text,
  updated_at timestamptz not null default now()
);
alter table public.kitchen_state enable row level security;

drop policy if exists "read own state"   on public.kitchen_state;
drop policy if exists "insert own state" on public.kitchen_state;
drop policy if exists "update own state" on public.kitchen_state;
drop policy if exists "delete own state" on public.kitchen_state;
create policy "read own state"   on public.kitchen_state for select using (auth.uid() = user_id);
create policy "insert own state" on public.kitchen_state for insert with check (auth.uid() = user_id);
create policy "update own state" on public.kitchen_state for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "delete own state" on public.kitchen_state for delete using (auth.uid() = user_id);

-- real-time sync between devices
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'kitchen_state') then
    alter publication supabase_realtime add table public.kitchen_state;
  end if;
end $$;

-- 2) In-app feedback
create table if not exists public.feedback (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references auth.users(id) on delete set null,
  kind       text,
  message    text not null,
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
drop policy if exists "send own feedback" on public.feedback;
create policy "send own feedback" on public.feedback for insert with check (auth.uid() = user_id);

-- 3) Recipe folder import (images + local videos)
--    The recipe itself stays inside kitchen_state.state.custom[] (JSON). Imported recipes carry these extra JSON fields:
--      media_type ('image'|'video'), media_id, source_folder, folder_cat, ocr ('pending'|'ok'|'failed'|'quota'|'none'), thumb_path, media_path, video_url
--    The table below mirrors the media metadata so it can be queried/synced without loading the whole state document.
create table if not exists public.recipe_media (
  user_id       uuid not null references auth.users(id) on delete cascade,
  recipe_id     text not null,
  media_type    text not null check (media_type in ('image','video')),
  source_folder text,
  category      text,
  image_path    text,          -- path inside the 'recipe-media' bucket (images only, resized to <=1600px)
  thumbnail_url text,          -- path inside the 'recipe-media' bucket (small JPEG)
  video_url     text,          -- optional external/hosted URL; local videos are NOT uploaded by default
  ocr_status    text default 'pending',
  created_at    timestamptz not null default now(),
  primary key (user_id, recipe_id)
);
alter table public.recipe_media enable row level security;
drop policy if exists "own media rows" on public.recipe_media;
create policy "own media rows" on public.recipe_media for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- private storage bucket, one folder per user: <user_id>/<recipe_id>.jpg and <user_id>/<recipe_id>.thumb.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recipe-media', 'recipe-media', false, 8388608, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
drop policy if exists "own media read"   on storage.objects;
drop policy if exists "own media write"  on storage.objects;
drop policy if exists "own media update" on storage.objects;
drop policy if exists "own media delete" on storage.objects;
create policy "own media read"   on storage.objects for select using (bucket_id = 'recipe-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own media write"  on storage.objects for insert with check (bucket_id = 'recipe-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own media update" on storage.objects for update using (bucket_id = 'recipe-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own media delete" on storage.objects for delete using (bucket_id = 'recipe-media' and (storage.foldername(name))[1] = auth.uid()::text);
