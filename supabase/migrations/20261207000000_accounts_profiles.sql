-- ProbOption accounts: one profile row per Supabase Auth user.
-- Holds onboarding progress, the compliance acknowledgement record and an (optional) verified linked wallet.
-- Wallet linking is NOT writable by clients: only the server (service role) can set linked_wallet after
-- verifying a SIWS signature, so a user can never claim a wallet they do not control.

create table if not exists public.profiles (
  id                      uuid primary key references auth.users (id) on delete cascade,
  handle                  text unique,
  display_name            text,
  avatar_url              text,
  experience_level        text,
  interests               text[] not null default '{}',
  onboarding_step         smallint not null default 0,
  onboarding_completed_at timestamptz,
  tour_completed_at       timestamptz,
  -- Compliance record (self-attestation; no KYC). Versioned so wording changes can force re-acknowledgement.
  risk_acknowledged_at    timestamptz,
  risk_ack_version        text,
  attestations            jsonb,
  -- Verified wallet link (server-written only)
  linked_wallet           text unique,
  linked_wallet_at        timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint profiles_handle_format
    check (handle is null or handle ~ '^[a-zA-Z0-9_]{3,24}$'),
  constraint profiles_experience_level
    check (experience_level is null or experience_level in ('beginner', 'intermediate', 'advanced')),
  constraint profiles_onboarding_step
    check (onboarding_step between 0 and 4)
);

alter table public.profiles enable row level security;

create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check ((select auth.uid()) = id);

create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Column-level privileges: clients can never touch linked_wallet / linked_wallet_at / created_at.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant insert (id, handle, display_name, avatar_url) on public.profiles to authenticated;
grant update (
  handle, display_name, avatar_url, experience_level, interests,
  onboarding_step, onboarding_completed_at, tour_completed_at,
  risk_acknowledged_at, risk_ack_version, attestations, updated_at
) on public.profiles to authenticated;

create or replace function public.profiles_touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.profiles_touch_updated_at();
