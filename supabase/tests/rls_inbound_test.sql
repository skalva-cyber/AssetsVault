-- Forwarded statements: members read their own family's rows only; nobody signed in can write them.
\set ON_ERROR_STOP on
create or replace function pg_temp.as_user(sub text, email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', sub, 'email', email, 'aal', 'aal2')::text, false);
end $$;

-- The webhook writes with the server key (here: the table owner).
reset role;
insert into public.inbound_statements (id, household_id, data) values ('inb_1', 'hh_A', '{"id":"inb_1","balance":1000,"status":"pending_review"}');
insert into public.inbound_statements (id, household_id, data) values ('inb_2', 'hh_B', '{"id":"inb_2","balance":5}');

set role authenticated;
do $$
declare n int; ok boolean;
begin
  perform pg_temp.as_user('22222222-2222-2222-2222-222222222222', 'mallory@example.com');
  select count(*) into n from public.inbound_statements where household_id = 'hh_A'; assert n = 0, 'mallory sees A forwarded statements';
  delete from public.inbound_statements where id = 'inb_1'; get diagnostics n = row_count; assert n = 0, 'mallory deleted A forwarded statement';
  begin insert into public.inbound_statements (id, household_id, data) values ('inb_x', 'hh_B', '{}'); ok := false;
  exception when insufficient_privilege then ok := true; end; assert ok, 'a signed-in user inserted a forwarded statement';

  perform pg_temp.as_user('33333333-3333-3333-3333-333333333333', 'arjun@example.com');
  select count(*) into n from public.inbound_statements; assert n = 1, 'arjun should see only household A rows';
  delete from public.inbound_statements where id = 'inb_1'; get diagnostics n = row_count; assert n = 0, 'a non-admin deleted a forwarded statement';
  begin update public.inbound_statements set data = '{"balance":1}' where id = 'inb_1'; ok := false;
  exception when insufficient_privilege then ok := true; end; assert ok, 'a member changed a forwarded statement';

  perform pg_temp.as_user('11111111-1111-1111-1111-111111111111', 'ravi@example.com');
  delete from public.inbound_statements where id = 'inb_1'; get diagnostics n = row_count; assert n = 1, 'the admin could not clear a handled statement';
  raise notice 'PASS forwarded statements (6 checks)';
end $$;
reset role;
