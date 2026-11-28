-- Row Level Security tests: run as the `authenticated` role with forged JWT claims.
\set ON_ERROR_STOP on
create or replace function pg_temp.as_user(sub text, email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', sub, 'email', email)::text, false);
end $$;

set role authenticated;

-- Ravi creates household A and adds himself as admin.
select pg_temp.as_user('11111111-1111-1111-1111-111111111111', 'ravi@example.com');
select public.create_household('hh_A', 'Ravi family', '{"id":"hh_A"}', 'mem_ravi', '{"id":"mem_ravi","email":"ravi@example.com","role":"admin"}');
insert into public.members values ('mem_arjun', 'hh_A', '{"id":"mem_arjun","email":"arjun@example.com","role":"adult"}');
insert into public.household_access (household_id, email) values ('hh_A', 'arjun@example.com');
insert into public.assets values ('ast_flat', 'hh_A', '{"title":"Flat","owners":[{"memberId":"mem_ravi","percent":100}]}');
insert into public.documents values ('doc_1', 'hh_A', '{"title":"Sale deed"}');
insert into storage.objects (bucket_id, name) values ('vault', 'hh_A/doc_1');

-- Mallory creates household B.
select pg_temp.as_user('22222222-2222-2222-2222-222222222222', 'mallory@example.com');
select public.create_household('hh_B', 'Mallory family', '{"id":"hh_B"}', 'mem_mal', '{"id":"mem_mal","email":"mallory@example.com","role":"admin"}');
-- Mallory cannot create a household that makes someone else its admin.
do $$ declare ok boolean; begin
  begin perform public.create_household('hh_C', 'x', '{}', 'mem_x', '{"email":"ravi@example.com","role":"admin"}'); ok := false;
  exception when others then ok := true; end; assert ok, 'household created for another user';
end $$;

do $$
declare n int; ok boolean;
begin
  -- 1. Mallory sees nothing of household A
  select count(*) into n from public.households where id = 'hh_A'; assert n = 0, 'mallory sees household A';
  select count(*) into n from public.members where household_id = 'hh_A'; assert n = 0, 'mallory sees A members';
  select count(*) into n from public.assets where household_id = 'hh_A'; assert n = 0, 'mallory sees A assets';
  select count(*) into n from public.documents; assert n = 0, 'mallory sees A documents';
  select count(*) into n from storage.objects where name like 'hh_A/%'; assert n = 0, 'mallory sees A files';
  select count(*) into n from public.households; assert n = 1, 'mallory should see only her household';
  -- 2. Mallory cannot write into A
  begin insert into public.assets values ('ast_x', 'hh_A', '{"owners":[{"memberId":"mem_mal","percent":100}]}'); ok := false;
  exception when insufficient_privilege then ok := true; end; assert ok, 'mallory inserted asset into A';
  begin insert into public.household_access values ('hh_A', 'mallory@example.com'); ok := false;
  exception when insufficient_privilege then ok := true; end; assert ok, 'mallory granted herself access to A';
  begin insert into storage.objects (bucket_id, name) values ('vault', 'hh_A/evil'); ok := false;
  exception when insufficient_privilege then ok := true; end; assert ok, 'mallory uploaded into A storage';
  update public.assets set data = '{"title":"hacked"}' where id = 'ast_flat'; get diagnostics n = row_count; assert n = 0, 'mallory updated A asset';
  delete from public.documents where id = 'doc_1'; get diagnostics n = row_count; assert n = 0, 'mallory deleted A document';
  update public.households set name = 'pwned' where id = 'hh_A'; get diagnostics n = row_count; assert n = 0, 'mallory renamed A';
  -- Moving her own asset into A is blocked too
  begin insert into public.assets values ('ast_m', 'hh_B', '{"owners":[{"memberId":"mem_mal","percent":100}]}'); ok := true;
  exception when insufficient_privilege then ok := false; end; assert ok, 'mallory cannot write own household';
  begin update public.assets set household_id = 'hh_A' where id = 'ast_m'; ok := false;
  exception when insufficient_privilege then ok := true; end; assert ok, 'mallory moved asset into A';
  raise notice 'PASS cross-household isolation (11 checks)';
end $$;

-- Arjun (adult member of A): reads household, may only write his own assets, cannot grant access.
select pg_temp.as_user('33333333-3333-3333-3333-333333333333', 'arjun@example.com');
do $$
declare n int; ok boolean;
begin
  select count(*) into n from public.assets where household_id = 'hh_A'; assert n = 1, 'arjun should read A';
  select count(*) into n from public.households where id = 'hh_B'; assert n = 0, 'arjun sees B';
  begin insert into public.assets values ('ast_arjun', 'hh_A', '{"owners":[{"memberId":"mem_arjun","percent":100}]}'); ok := true;
  exception when insufficient_privilege then ok := false; end; assert ok, 'arjun cannot add own asset';
  update public.assets set data = '{"owners":[{"memberId":"mem_ravi","percent":100}],"title":"x"}' where id = 'ast_flat'; get diagnostics n = row_count; assert n = 0, 'arjun edited Ravi asset';
  begin insert into public.household_access values ('hh_A', 'friend@example.com'); ok := false;
  exception when insufficient_privilege then ok := true; end; assert ok, 'arjun (non-admin) granted access';
  begin update public.members set data = '{"id":"mem_arjun","email":"arjun@example.com","role":"admin"}' where id = 'mem_arjun'; ok := false;
  exception when insufficient_privilege then ok := true; end; assert ok, 'arjun promoted himself to admin';
  delete from public.assets where id = 'ast_arjun'; get diagnostics n = row_count; assert n = 0, 'non-admin hard-deleted asset';
  raise notice 'PASS role checks inside a household (7 checks)';
end $$;

-- Anonymous (not signed in): nothing.
select pg_temp.as_user('', '');
do $$
declare n int;
begin
  select count(*) into n from public.households; assert n = 0, 'anonymous sees households';
  select count(*) into n from public.assets; assert n = 0, 'anonymous sees assets';
  select count(*) into n from storage.objects; assert n = 0, 'anonymous sees files';
  raise notice 'PASS signed-out user sees nothing (3 checks)';
end $$;
reset role;
\echo ALL RLS TESTS PASSED
