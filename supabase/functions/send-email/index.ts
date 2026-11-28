// Supabase Edge Function: sends an email through Resend. The API key never leaves the server.
// Only signed-in users may call it, and only to addresses of members of their own household.
// Deploy: supabase functions deploy send-email && supabase secrets set RESEND_API_KEY=... EMAIL_FROM="AssetsVault <vault@yourdomain>"
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const auth = req.headers.get('Authorization') ?? '';
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: user } = await supabase.auth.getUser();
  if (!user?.user) return new Response('Unauthorized', { status: 401 });
  const msg = await req.json();
  // RLS limits this query to the caller's household(s): recipients must be household members.
  const { data: rows, error } = await supabase.from('household_access').select('email');
  if (error) return new Response(error.message, { status: 500 });
  const allowed = new Set((rows ?? []).map((r: any) => r.email));
  const to = (msg.to ?? []).filter((e: string) => allowed.has(e.toLowerCase()));
  if (!to.length) return new Response('No permitted recipients', { status: 400 });
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: Deno.env.get('EMAIL_FROM') ?? 'AssetsVault <onboarding@resend.dev>',
      to, subject: msg.subject, text: msg.text, html: msg.html,
      attachments: (msg.attachments ?? []).map((a: any) => ({ filename: a.filename, content: a.base64 })),
    }),
  });
  const body = await res.text();
  return new Response(body, { status: res.status, headers: { 'Content-Type': 'application/json' } });
});
