-- ProbOption accounts: per-network saved wallet addresses on public.profiles.
-- Allows a signed-in user to save a Mainnet and/or Testnet wallet address (and optional
-- wallet adapter preference) so it persists across state changes and devices.
-- Cryptographically verified SIWS ownership remains on profiles.linked_wallet (server-only).

alter table public.profiles
  add column if not exists mainnet_wallet text,
  add column if not exists mainnet_wallet_adapter text,
  add column if not exists testnet_wallet text,
  add column if not exists testnet_wallet_adapter text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_mainnet_wallet_format'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_mainnet_wallet_format
      check (mainnet_wallet is null or mainnet_wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_testnet_wallet_format'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_testnet_wallet_format
      check (testnet_wallet is null or testnet_wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_mainnet_wallet_adapter_len'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_mainnet_wallet_adapter_len
      check (mainnet_wallet_adapter is null or char_length(mainnet_wallet_adapter) between 1 and 64);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_testnet_wallet_adapter_len'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_testnet_wallet_adapter_len
      check (testnet_wallet_adapter is null or char_length(testnet_wallet_adapter) between 1 and 64);
  end if;
end $$;

grant insert (
  mainnet_wallet, mainnet_wallet_adapter,
  testnet_wallet, testnet_wallet_adapter
) on public.profiles to authenticated;

grant update (
  mainnet_wallet, mainnet_wallet_adapter,
  testnet_wallet, testnet_wallet_adapter
) on public.profiles to authenticated;
