-- ============================================================================
-- TazBlur — Supabase schema (step A1)
-- Run this whole file once in: Supabase Dashboard -> SQL Editor -> New query.
-- It is safe to run again: tables, policies, functions and triggers are
-- created with IF NOT EXISTS / OR REPLACE / DROP ... IF EXISTS.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Profiles: one row per auth user.
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  best_laps jsonb not null default '{}'::jsonb,
  unlocked_cars text[] not null default '{}'::text[],
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),

  constraint profiles_username_format
    check (username ~ '^[A-Za-z0-9_]{3,16}$'),
  constraint profiles_best_laps_object
    check (jsonb_typeof(best_laps) = 'object'),
  constraint profiles_settings_object
    check (jsonb_typeof(settings) = 'object')
);

comment on table public.profiles is
  'Player progress. One row per auth.users row, created by on_auth_user_created.';

-- ---------------------------------------------------------------------------
-- 2. Row Level Security: each player can only touch their own row.
--    There is intentionally no DELETE policy: deleting the auth user cascades.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Only signed-in users get table privileges. The sign-up pre-check goes
-- through the SECURITY DEFINER function below instead of reading the table.
grant select, insert, update on public.profiles to authenticated;
revoke all on public.profiles from anon;

-- ---------------------------------------------------------------------------
-- 3. Username availability check (case-sensitive, per project decision).
--    RLS hides other players' rows, so sign-up calls this RPC instead.
-- ---------------------------------------------------------------------------
create or replace function public.username_available(candidate text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1 from public.profiles where username = candidate
  );
$$;

revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Create the profile automatically after a user signs up.
--    Email sign-up passes { username } in options.data, which Supabase stores
--    in auth.users.raw_user_meta_data. OAuth users (Google) have no username,
--    so a safe one is derived from their email and de-duplicated.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  metadata_username text;
  base_username text;
  final_username text;
  suffix integer := 0;
begin
  metadata_username := nullif(btrim(new.raw_user_meta_data ->> 'username'), '');

  if metadata_username is not null then
    -- The client validates this too, but the database is the source of truth.
    if metadata_username !~ '^[A-Za-z0-9_]{3,16}$' then
      raise exception 'invalid_username' using errcode = 'P0001';
    end if;

    -- Case-sensitive uniqueness: alex and Alex are different accounts.
    if exists (
      select 1 from public.profiles where username = metadata_username
    ) then
      raise exception 'username_taken' using errcode = 'P0001';
    end if;

    final_username := metadata_username;
  else
    base_username := regexp_replace(
      split_part(coalesce(new.email, 'player'), '@', 1),
      '[^A-Za-z0-9_]',
      '_',
      'g'
    );
    base_username := left(base_username, 16);

    if length(base_username) < 3 then
      base_username := 'player';
    end if;

    final_username := base_username;

    while exists (
      select 1 from public.profiles where username = final_username
    ) loop
      suffix := suffix + 1;
      final_username :=
        left(base_username, greatest(3, 16 - length(suffix::text) - 1))
        || '_' || suffix::text;

      if suffix > 9999 then
        final_username := 'player_' || substr(new.id::text, 1, 8);
        exit;
      end if;
    end loop;
  end if;

  insert into public.profiles (id, username)
  values (new.id, final_username);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 5. Quick verification (optional): run these after creating a test account.
--    select * from public.profiles;
--    select public.username_available('some_name');
-- ---------------------------------------------------------------------------
