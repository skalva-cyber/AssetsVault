-- Statement forwarding (plan section 12e). A family member forwards a bank or broker statement email to the
-- family's own address (<alias>@vault.getassetsvault.com). The /api/inbound-email webhook checks the sender,
-- reads the statement, keeps only the figures (account numbers cut to the last 4 digits) and stores them here.
-- The app then shows each one under "Needs you" on the Statement Agent screen. Nothing is ever applied by itself.
create table if not exists public.inbound_statements (
  id text primary key,
  household_id text not null references public.households(id) on delete cascade,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists inbound_statements_household_idx on public.inbound_statements (household_id, created_at);
alter table public.inbound_statements enable row level security;

-- Family members read their own family's forwarded statements; admins clear them once handled.
-- There is no insert or update policy: only the webhook (with the server's service key) writes rows.
drop policy if exists inbound_select on public.inbound_statements;
create policy inbound_select on public.inbound_statements for select using (public.is_household_member(household_id));
drop policy if exists inbound_delete on public.inbound_statements;
create policy inbound_delete on public.inbound_statements for delete using (public.is_household_admin(household_id));
-- Same 2-step sign-in rule as every other family table (see 20261201000000_mfa_required.sql).
drop policy if exists inbound_statements_mfa on public.inbound_statements;
create policy inbound_statements_mfa on public.inbound_statements as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
revoke all on public.inbound_statements from anon;
grant select, delete on public.inbound_statements to authenticated;

-- The webhook finds a family by its forwarding alias without reading whole household rows.
create index if not exists households_inbound_alias_idx on public.households ((data -> 'settings' ->> 'inboundAlias'));
