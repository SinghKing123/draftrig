-- Draftrig database schema.
--
-- Run this once in the Supabase SQL editor (Dashboard -> SQL Editor -> New
-- query). It is safe to run more than once.
--
-- Identity comes from Auth0, not from Supabase. Supabase is configured to
-- trust Auth0's signing keys (Dashboard -> Authentication -> Third-Party
-- Auth), every request from the browser carries an Auth0 access token, and the
-- policies below read the caller out of that token.
--
-- That is why nothing here mentions auth.uid() or auth.users. auth.uid() reads
-- the subject of a token Supabase issued itself, and Supabase no longer issues
-- one — it would be null on every request, so a policy written against it
-- matches no rows and every read comes back empty with no error to explain it.
-- The subject of the Auth0 token is what identifies a caller, and it is a
-- string like 'google-oauth2|10769150350006150715' rather than a uuid.

create extension if not exists "pgcrypto";

-- The caller, according to the token they presented. Null when anonymous.
--
-- Null as well for somebody whose email address has never been confirmed.
--
-- Auth0 signs a new database-connection user in straight away and issues
-- them a working token; it does not wait for them to open the mail. So the
-- subject alone is not enough to write rows under: somebody could sign up
-- as an address they do not own and their work would land in the database
-- under it. The post-login Action in auth0/require-verified-email.js stops
-- that token being issued at all, and this is the belt to its braces --
-- the database stops caring whether that Action is still in the flow.
--
-- The claim is namespaced because Auth0 requires it on anything custom, and
-- it is set by that same Action. A token minted before the Action was
-- installed has no such claim and is refused, which is the right way round:
-- a missing claim is not a passing one.
create or replace function public.auth_sub()
returns text language sql stable as $$
  select case
    when (current_setting('request.jwt.claims', true)::jsonb
           ->> 'https://draftrig.com/email_verified') = 'true'
    then nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')
    else null
  end
$$;

/* ------------------------------------------------------------------ */
/* Projects                                                            */
/* ------------------------------------------------------------------ */

create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  -- An Auth0 subject. Text, and with no foreign key, because the users live
  -- in Auth0 and this database has no table to point at.
  owner       text not null,
  name        text not null default 'Untitled build',
  -- The whole document: parts by id plus their parameters and connections.
  -- No geometry is stored; it is regenerated on load.
  doc         jsonb not null,
  part_count  integer not null default 0,
  -- Set true to make a project readable by anyone with the link.
  is_public   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists projects_owner_updated_idx
  on public.projects (owner, updated_at desc);

create index if not exists projects_public_idx
  on public.projects (is_public, updated_at desc) where is_public;

-- Keep updated_at honest even if a client forgets to send it.
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists projects_touch_updated_at on public.projects;
create trigger projects_touch_updated_at
  before update on public.projects
  for each row execute function public.touch_updated_at();

alter table public.projects enable row level security;

drop policy if exists "own projects are readable" on public.projects;
create policy "own projects are readable"
  on public.projects for select
  using (public.auth_sub() = owner or is_public);

drop policy if exists "insert own projects" on public.projects;
create policy "insert own projects"
  on public.projects for insert
  with check (public.auth_sub() = owner);

drop policy if exists "update own projects" on public.projects;
create policy "update own projects"
  on public.projects for update
  using (public.auth_sub() = owner)
  with check (public.auth_sub() = owner);

drop policy if exists "delete own projects" on public.projects;
create policy "delete own projects"
  on public.projects for delete
  using (public.auth_sub() = owner);

/* ------------------------------------------------------------------ */
/* Profiles                                                            */
/* ------------------------------------------------------------------ */

-- A row per user. Auth0 holds the real account; this is the part of it this
-- database needs to join against, plus somewhere for a plan or a billing
-- customer id to live when subscriptions are added.
--
-- There is no trigger filling this in. The old schema had one on
-- auth.users, which fired when Supabase created an account; nothing inserts
-- into auth.users any more, so the app writes its own row on first sign-in.
create table if not exists public.profiles (
  id           text primary key,
  email        text,
  display_name text,
  avatar_url   text,
  -- Not read. The plan that counts is in `subscriptions`, further down,
  -- because a person can update this row themselves.
  plan         text not null default 'free',
  created_at   timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "read own profile" on public.profiles;
create policy "read own profile"
  on public.profiles for select using (public.auth_sub() = id);

drop policy if exists "upsert own profile" on public.profiles;
create policy "upsert own profile"
  on public.profiles for insert with check (public.auth_sub() = id);

drop policy if exists "update own profile" on public.profiles;
create policy "update own profile"
  on public.profiles for update
  using (public.auth_sub() = id) with check (public.auth_sub() = id);

/* ------------------------------------------------------------------ */
/* Plans, and what the assistant has been used for                      */
/* ------------------------------------------------------------------ */

-- Who is on which plan.
--
-- A table of its own, and not the `plan` column on profiles, because a
-- person may update their own profile row and so could have written
-- 'pro' into it. Nothing a browser holds can write here: there is a
-- policy for reading your own row and none for anything else. The only
-- writer is the Stripe webhook, with the service key (ai/server/billing).
create table if not exists public.subscriptions (
  owner               text primary key,
  plan                text not null default 'free',
  stripe_customer     text,
  stripe_subscription text,
  status              text,
  current_period_end  timestamptz,
  updated_at          timestamptz not null default now()
);

alter table public.subscriptions enable row level security;

drop policy if exists "read own subscription" on public.subscriptions;
create policy "read own subscription"
  on public.subscriptions for select using (public.auth_sub() = owner);

-- What each plan allows. Change a number here and it applies at once;
-- nothing needs deploying. A credit is about a thousand tokens of input.
create table if not exists public.drafter_plans (
  plan    text primary key,
  credits integer not null,
  period  text not null check (period in ('day', 'month'))
);

-- 'admin' is never sold: it is given by hand, as a subscriptions row with no
-- end date, to the people who run the site.
insert into public.drafter_plans (plan, credits, period) values
  ('free', 100, 'month'),
  ('pro', 500, 'month'),
  ('admin', 999999, 'month')
on conflict (plan) do update set credits = excluded.credits, period = excluded.period;

alter table public.drafter_plans enable row level security;

drop policy if exists "plans are public" on public.drafter_plans;
create policy "plans are public"
  on public.drafter_plans for select using (true);

-- Credits used, one row per person per period. Readable by its owner and
-- written only by the functions below.
create table if not exists public.drafter_usage (
  owner        text not null,
  period       text not null,
  period_start date not null,
  credits      integer not null default 0,
  rounds       integer not null default 0,
  updated_at   timestamptz not null default now(),
  primary key (owner, period, period_start)
);

alter table public.drafter_usage enable row level security;

drop policy if exists "read own usage" on public.drafter_usage;
create policy "read own usage"
  on public.drafter_usage for select using (public.auth_sub() = owner);

-- Credits set aside for a reply that is being written. They count as used
-- from the moment they are held, so two requests sent at once cannot both
-- spend the same last credit. A hold that is never settled (the server
-- died mid-reply) stops counting after five minutes. No policies: nothing
-- outside the functions below can see or touch this table.
create table if not exists public.drafter_holds (
  id         uuid primary key default gen_random_uuid(),
  owner      text not null,
  credits    integer not null,
  created_at timestamptz not null default now()
);
create index if not exists drafter_holds_owner on public.drafter_holds (owner);

alter table public.drafter_holds enable row level security;

-- Every charge, one row each, never changed afterwards. This is the record
-- to read when somebody asks where their credits went.
create table if not exists public.drafter_ledger (
  id      bigint generated always as identity primary key,
  owner   text not null,
  at      timestamptz not null default now(),
  credits integer not null,
  plan    text,
  model   text,
  tokens  jsonb
);
create index if not exists drafter_ledger_owner_at on public.drafter_ledger (owner, at desc);
create index if not exists drafter_ledger_at on public.drafter_ledger (at);

alter table public.drafter_ledger enable row level security;

drop policy if exists "read own ledger" on public.drafter_ledger;
create policy "read own ledger"
  on public.drafter_ledger for select using (public.auth_sub() = owner);

-- Limits that protect the bill, whoever is asking.
--   daily_budget   credits across every account in one UTC day. When it is
--                  reached the assistant stops for everyone until tomorrow.
--   max_holds      replies one account may have in progress at once.
create table if not exists public.drafter_settings (
  key   text primary key,
  value integer not null
);

insert into public.drafter_settings (key, value) values
  ('daily_budget', 20000),
  ('max_holds', 2)
on conflict (key) do nothing;

alter table public.drafter_settings enable row level security;

-- An earlier draft let a signed-in browser add to its own count. Nothing
-- outside the server writes the count now.
drop function if exists public.drafter_spend(integer);

-- One account's plan and what is left of it. Not callable from a browser:
-- it takes the name of the person, so only the server may ask.
create or replace function public.drafter_account(p_owner text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p       text;
  lim     integer;
  per     text;
  start_d date;
  spent   integer;
  held    integer;
  today   date := (now() at time zone 'utc')::date;
begin
  -- Pro lasts as long as Stripe says it is paid for, with three days'
  -- grace for a webhook that arrives late. Admin rows have no end date.
  select s.plan into p
    from subscriptions s
   where s.owner = p_owner
     and s.plan in ('pro', 'admin')
     and (s.current_period_end is null or s.current_period_end > now() - interval '3 days');
  p := coalesce(p, 'free');

  select d.credits, d.period into lim, per from drafter_plans d where d.plan = p;
  if lim is null then
    p := 'free';
    select d.credits, d.period into lim, per from drafter_plans d where d.plan = 'free';
  end if;
  lim := coalesce(lim, 0);
  per := coalesce(per, 'day');

  start_d := case when per = 'month' then date_trunc('month', today)::date else today end;

  select u.credits into spent
    from drafter_usage u
   where u.owner = p_owner and u.period = per and u.period_start = start_d;

  select coalesce(sum(h.credits), 0) into held
    from drafter_holds h
   where h.owner = p_owner and h.created_at > now() - interval '5 minutes';

  return jsonb_build_object(
    'signed_in', true,
    'sub', p_owner,
    'plan', p,
    'used', coalesce(spent, 0) + held,
    'limit', lim,
    'period', per,
    'period_start', start_d,
    'resets', to_char(
      case when per = 'month' then (start_d + interval '1 month') else (start_d + interval '1 day') end,
      'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  );
end $$;

-- The same, for whoever the token belongs to. Reads only. It takes no
-- argument that names a person, so the only account a browser can ever
-- ask about is its own.
create or replace function public.drafter_allowance()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me text := public.auth_sub();
begin
  if me is null then
    return jsonb_build_object('signed_in', false);
  end if;
  return public.drafter_account(me);
end $$;

-- Set credits aside before the model is called. Server only.
--
-- Everything for one account happens one request at a time (the advisory
-- lock), so the check and the hold cannot be split by a second request.
-- Grants what was asked for or what is left, whichever is less; the server
-- sizes the reply to what was granted.
create or replace function public.drafter_reserve(p_owner text, p_want integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a        jsonb;
  remaining integer;
  open_n   integer;
  max_n    integer;
  budget   integer;
  today_n  bigint;
  granted  integer;
  hold_id  uuid;
begin
  if p_owner is null or p_owner = '' then
    return jsonb_build_object('ok', false, 'reason', 'signin');
  end if;
  perform pg_advisory_xact_lock(hashtext('drafter:' || p_owner));

  delete from drafter_holds where created_at <= now() - interval '5 minutes';

  a := public.drafter_account(p_owner);
  remaining := (a ->> 'limit')::integer - (a ->> 'used')::integer;
  if remaining <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'no_credits', 'account', a);
  end if;

  select value into max_n from drafter_settings where key = 'max_holds';
  select count(*) into open_n from drafter_holds where owner = p_owner;
  if open_n >= coalesce(max_n, 2) then
    return jsonb_build_object('ok', false, 'reason', 'busy', 'account', a);
  end if;

  select value into budget from drafter_settings where key = 'daily_budget';
  if budget is not null then
    select coalesce(sum(credits), 0) into today_n
      from drafter_ledger
     where at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
    if today_n >= budget then
      return jsonb_build_object('ok', false, 'reason', 'budget', 'account', a);
    end if;
  end if;

  granted := least(remaining, greatest(1, least(coalesce(p_want, 1), 500)));
  insert into drafter_holds (owner, credits) values (p_owner, granted) returning id into hold_id;

  return jsonb_build_object('ok', true, 'hold', hold_id, 'granted', granted,
                            'account', public.drafter_account(p_owner));
end $$;

-- Replace a hold with what the reply really cost. Server only.
--
-- A hold can be settled once: the row is deleted as it is read, so a
-- second call with the same id finds nothing and charges nothing. Zero
-- credits releases the hold without charging, for a reply that failed.
create or replace function public.drafter_settle(p_hold uuid, p_credits integer, p_model text default null, p_tokens jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  who text;
  a   jsonb;
  n   integer := greatest(0, least(coalesce(p_credits, 0), 500));
begin
  delete from drafter_holds where id = p_hold returning owner into who;
  if who is null then
    return jsonb_build_object('ok', false, 'reason', 'no_hold');
  end if;
  perform pg_advisory_xact_lock(hashtext('drafter:' || who));

  if n > 0 then
    a := public.drafter_account(who);
    insert into drafter_usage (owner, period, period_start, credits, rounds)
    values (who, a ->> 'period', (a ->> 'period_start')::date, n, 1)
    on conflict (owner, period, period_start)
    do update set credits = drafter_usage.credits + n,
                  rounds = drafter_usage.rounds + 1,
                  updated_at = now();
    insert into drafter_ledger (owner, credits, plan, model, tokens)
    values (who, n, a ->> 'plan', p_model, p_tokens);
  end if;

  return jsonb_build_object('ok', true, 'account', public.drafter_account(who));
end $$;

-- Who may call what. A browser holds the anon key and a person's token,
-- and with those it can read its own allowance and nothing else. The three
-- functions that name a person or change a count answer only to the
-- service key, which lives in the Worker's secrets.
revoke all on function public.drafter_allowance() from public;
grant execute on function public.drafter_allowance() to anon, authenticated;

revoke all on function public.drafter_account(text) from public, anon, authenticated;
revoke all on function public.drafter_reserve(text, integer) from public, anon, authenticated;
revoke all on function public.drafter_settle(uuid, integer, text, jsonb) from public, anon, authenticated;
grant execute on function public.drafter_account(text) to service_role;
grant execute on function public.drafter_reserve(text, integer) to service_role;
grant execute on function public.drafter_settle(uuid, integer, text, jsonb) to service_role;

/* ------------------------------------------------------------------ */
/* Migrating from the Supabase-auth version of this schema              */
/* ------------------------------------------------------------------ */

-- Only needed if the old schema was ever run and has rows in it. The owner
-- column was a uuid keyed to auth.users; there is no way to map those to
-- Auth0 subjects automatically, so this is here to be read rather than run.
--
--   alter table public.projects drop constraint if exists projects_owner_fkey;
--   alter table public.projects alter column owner type text using owner::text;
--   drop trigger if exists on_auth_user_created on auth.users;
--   drop function if exists public.handle_new_user();
--
-- After that, existing rows carry uuids no signed-in caller will ever match,
-- so they are invisible rather than dangerous. Delete them or reassign them by
-- hand once you know which Auth0 account each belongs to.
