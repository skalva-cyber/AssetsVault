-- 2-step sign-in: once Ravi has an authenticator app, his data needs a sign-in that checked the app code (aal2).
\set ON_ERROR_STOP on
create or replace function pg_temp.as_user_aal(sub text, email text, aal text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', sub, 'email', email, 'aal', aal)::text, false);
end $$;
insert into auth.mfa_factors (user_id, status) values ('11111111-1111-1111-1111-111111111111', 'verified');
set role authenticated;
do $$
declare n int; ok boolean;
begin
  perform pg_temp.as_user_aal('11111111-1111-1111-1111-111111111111', 'ravi@example.com', 'aal1');
  select count(*) into n from public.assets where household_id = 'hh_A'; assert n = 0, 'email code alone opens data of an account with an app';
  select count(*) into n from storage.objects where name like 'hh_A/%'; assert n = 0, 'email code alone opens files';
  begin insert into public.assets values ('ast_mfa', 'hh_A', '{"owners":[{"memberId":"mem_ravi","percent":100}]}'); ok := false;
  exception when insufficient_privilege then ok := true; end; assert ok, 'email code alone could write';
  perform pg_temp.as_user_aal('11111111-1111-1111-1111-111111111111', 'ravi@example.com', 'aal2');
  select count(*) into n from public.assets where household_id = 'hh_A'; assert n >= 1, 'app code should open the data';
  -- Arjun has no app: the email code is enough for him.
  perform pg_temp.as_user_aal('33333333-3333-3333-3333-333333333333', 'arjun@example.com', 'aal1');
  select count(*) into n from public.households where id = 'hh_A'; assert n = 1, 'members without an app are not blocked';
  raise notice 'PASS 2-step sign-in enforced by the server (5 checks)';
end $$;
reset role;
\echo ALL MFA RLS TESTS PASSED
