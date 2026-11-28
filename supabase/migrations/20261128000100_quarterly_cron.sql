-- Schedules the quarterly summary at 09:00 IST (03:30 UTC) on 1 Jan, 1 Apr, 1 Jul, 1 Oct.
-- Requires the pg_cron and pg_net extensions (enable them in Supabase Dashboard > Database > Extensions)
-- and two settings: app.functions_url (https://<project>.functions.supabase.co) and app.cron_secret.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('familyvault-quarterly-summary', '30 3 1 1,4,7,10 *', $$
  select net.http_post(
    url := current_setting('app.functions_url') || '/quarterly-summary',
    headers := jsonb_build_object('x-cron-secret', current_setting('app.cron_secret'), 'Content-Type', 'application/json'),
    body := '{}'::jsonb);
$$);
