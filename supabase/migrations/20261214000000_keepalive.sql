-- Keep-alive heartbeat for the free Supabase plan.
-- Supabase pauses a free project that gets too little real database activity in 7 days.
-- A refused read (anonymous key, "permission denied") was not enough: the project paused on
-- 2026-12-07..10 although the old keep-alive ran every 3 days. The GitHub keep-alive job now
-- calls this function twice a day: a real write that succeeds, with no family data involved.
create table if not exists public.keepalive (
  id integer primary key default 1 check (id = 1),
  pinged_at timestamptz not null default now(),
  pings bigint not null default 0
);
alter table public.keepalive enable row level security;
-- No policies and no grants: nobody reads or writes the table directly.
revoke all on public.keepalive from anon, authenticated;

create or replace function public.keepalive_ping() returns timestamptz
language sql volatile security definer set search_path = public as $$
  insert into public.keepalive as k (id, pinged_at, pings) values (1, now(), 1)
  on conflict (id) do update set pinged_at = now(), pings = k.pings + 1
  returning k.pinged_at;
$$;
revoke all on function public.keepalive_ping() from public;
grant execute on function public.keepalive_ping() to anon, authenticated;
