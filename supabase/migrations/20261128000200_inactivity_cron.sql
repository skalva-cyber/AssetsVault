-- Daily nominee hand-over check (see supabase/functions/inactivity-check).
select cron.schedule('assetsvault-inactivity-check', '0 4 * * *', $$
  select net.http_post(
    url := current_setting('app.functions_url') || '/inactivity-check',
    headers := jsonb_build_object('x-cron-secret', current_setting('app.cron_secret'), 'Content-Type', 'application/json'),
    body := '{}'::jsonb);
$$);
