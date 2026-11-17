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
