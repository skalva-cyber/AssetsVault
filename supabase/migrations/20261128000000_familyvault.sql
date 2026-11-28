-- FamilyVault schema for Supabase (Postgres) with Row Level Security.
-- Every row carries household_id; a user can only touch households their email was granted.
-- Documents are encrypted on the device before upload; the server only ever stores ciphertext.

create table if not exists public.households (
  id text primary key,
  name text not null,
  data jsonb not null,               -- full Household object (wrappedKey, keySalt, settings)
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.household_access (
  household_id text not null references public.households(id) on delete cascade,
  email text not null,
  granted_at timestamptz not null default now(),
  primary key (household_id, email)
);

-- Generic record tables: the app stores typed JSON in `data`; ids and household are columns for RLS.
do $$
declare t text;
begin
  foreach t in array array['members','assets','documents','identities','activity','emails','reports','approvals','categories'] loop
    execute format($f$
      create table if not exists public.%I (
        id text primary key,
        household_id text not null references public.households(id) on delete cascade,
        data jsonb not null,
        updated_at timestamptz not null default now()
      );
      create index if not exists %I on public.%I (household_id);
    $f$, t, t || '_household_idx', t);
  end loop;
end $$;

-- ---------- helper functions (security definer so policies don't recurse) ----------
create or replace function public.current_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create or replace function public.is_household_member(hid text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.household_access a where a.household_id = hid and a.email = public.current_email());
$$;

create or replace function public.current_member_id(hid text) returns text
language sql stable security definer set search_path = public as $$
  select m.id from public.members m
  where m.household_id = hid and lower(m.data ->> 'email') = public.current_email() and (m.data ->> 'deletedAt') is null
  limit 1;
$$;

create or replace function public.is_household_admin(hid text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_household_member(hid) and exists (
    select 1 from public.members m
    where m.household_id = hid and lower(m.data ->> 'email') = public.current_email()
      and m.data ->> 'role' = 'admin' and (m.data ->> 'deletedAt') is null);
$$;

-- An adult may write an asset only if every owner is themselves or a minor they are guardian of.
create or replace function public.can_write_asset(hid text, asset jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_household_admin(hid) or (
    public.is_household_member(hid) and jsonb_array_length(coalesce(asset -> 'owners', '[]'::jsonb)) > 0 and not exists (
      select 1 from jsonb_array_elements(asset -> 'owners') o
      where o ->> 'memberId' <> coalesce(public.current_member_id(hid), '')
        and not exists (select 1 from public.members m where m.id = o ->> 'memberId' and m.household_id = hid
                        and (m.data -> 'guardianIds') ? coalesce(public.current_member_id(hid), ''))
    ));
$$;

-- Creates a household, grants the creator access and adds them as the first admin, atomically
-- (bootstrap: RLS would otherwise block the very first member row).
create or replace function public.create_household(p_id text, p_name text, p_data jsonb, p_admin_id text, p_admin jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if lower(p_admin ->> 'email') <> public.current_email() or p_admin ->> 'role' <> 'admin' then
    raise exception 'the first admin must be the signed-in user';
  end if;
  insert into public.households (id, name, data, created_by) values (p_id, p_name, p_data, auth.uid());
  insert into public.household_access (household_id, email) values (p_id, public.current_email());
  insert into public.members (id, household_id, data) values (p_admin_id, p_id, p_admin);
end $$;

-- ---------- Row Level Security ----------
alter table public.households enable row level security;
alter table public.household_access enable row level security;

drop policy if exists households_select on public.households;
create policy households_select on public.households for select using (public.is_household_member(id));
drop policy if exists households_update on public.households;
create policy households_update on public.households for update using (public.is_household_admin(id)) with check (public.is_household_admin(id));

drop policy if exists access_select on public.household_access;
create policy access_select on public.household_access for select using (public.is_household_member(household_id));
drop policy if exists access_insert on public.household_access;
create policy access_insert on public.household_access for insert with check (public.is_household_admin(household_id));
drop policy if exists access_delete on public.household_access;
create policy access_delete on public.household_access for delete using (public.is_household_admin(household_id));

do $$
declare t text;
begin
  foreach t in array array['members','assets','documents','identities','activity','emails','reports','approvals','categories'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select using (public.is_household_member(household_id))', t || '_select', t);
  end loop;
end $$;

-- Members, categories, approvals: admins write (members may update their own profile).
drop policy if exists members_write on public.members;
create policy members_write on public.members for insert with check (public.is_household_admin(household_id));
drop policy if exists members_update on public.members;
create policy members_update on public.members for update
  using (public.is_household_admin(household_id) or id = public.current_member_id(household_id))
  with check (public.is_household_admin(household_id) or (id = public.current_member_id(household_id) and data ->> 'role' <> 'admin'));

drop policy if exists categories_write on public.categories;
create policy categories_write on public.categories for all using (public.is_household_admin(household_id)) with check (public.is_household_admin(household_id));

drop policy if exists approvals_insert on public.approvals;
create policy approvals_insert on public.approvals for insert with check (public.is_household_member(household_id));
drop policy if exists approvals_update on public.approvals;
create policy approvals_update on public.approvals for update using (public.is_household_admin(household_id)) with check (public.is_household_admin(household_id));

-- Assets: ownership-aware writes. Hard delete (purge) only by admins.
drop policy if exists assets_insert on public.assets;
create policy assets_insert on public.assets for insert with check (public.can_write_asset(household_id, data));
drop policy if exists assets_update on public.assets;
create policy assets_update on public.assets for update using (public.can_write_asset(household_id, data)) with check (public.can_write_asset(household_id, data));
drop policy if exists assets_delete on public.assets;
create policy assets_delete on public.assets for delete using (public.is_household_admin(household_id));

-- Documents / identities / activity / emails / reports: any member of the household.
do $$
declare t text;
begin
  foreach t in array array['documents','identities','activity','emails','reports'] loop
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('create policy %I on public.%I for insert with check (public.is_household_member(household_id))', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for update using (public.is_household_member(household_id)) with check (public.is_household_member(household_id))', t || '_update', t);
  end loop;
end $$;
-- Activity log is append-only (no update/delete policy for it).
drop policy if exists activity_update on public.activity;
drop policy if exists documents_delete on public.documents;
create policy documents_delete on public.documents for delete using (public.is_household_admin(household_id));

-- ---------- Private storage bucket for encrypted documents: <household_id>/<doc_id> ----------
insert into storage.buckets (id, name, public) values ('vault', 'vault', false) on conflict (id) do nothing;

drop policy if exists vault_read on storage.objects;
create policy vault_read on storage.objects for select using (bucket_id = 'vault' and public.is_household_member((storage.foldername(name))[1]));
drop policy if exists vault_write on storage.objects;
create policy vault_write on storage.objects for insert with check (bucket_id = 'vault' and public.is_household_member((storage.foldername(name))[1]));
drop policy if exists vault_update on storage.objects;
create policy vault_update on storage.objects for update using (bucket_id = 'vault' and public.is_household_member((storage.foldername(name))[1]));
drop policy if exists vault_delete on storage.objects;
create policy vault_delete on storage.objects for delete using (bucket_id = 'vault' and public.is_household_admin((storage.foldername(name))[1]));

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.create_household(text, text, jsonb, text, jsonb) to authenticated;
revoke all on all tables in schema public from anon;
