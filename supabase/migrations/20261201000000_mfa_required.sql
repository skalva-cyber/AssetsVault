-- Optional 2-step sign-in (Settings > Security > Authenticator app).
-- Once a person has set up an authenticator app, the server refuses their data until the app code was entered
-- in this sign-in (assurance level aal2). People without an app keep signing in with the email code only.
-- Restrictive policies are ANDed with the household policies in 20261128000000_familyvault.sql.
create or replace function public.mfa_ok() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;
grant execute on function public.mfa_ok() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['households','household_access','members','assets','documents','identities','activity','emails','reports','approvals','categories'] loop
    execute format('drop policy if exists %I on public.%I', t || '_mfa', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok())', t || '_mfa', t);
  end loop;
end $$;

drop policy if exists vault_mfa on storage.objects;
create policy vault_mfa on storage.objects as restrictive for all to authenticated using (bucket_id <> 'vault' or public.mfa_ok()) with check (bucket_id <> 'vault' or public.mfa_ok());
