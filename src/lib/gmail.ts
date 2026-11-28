// Gmail connection for the statement agent (web): Google's own sign-in pop-up grants a short-lived,
// READ-ONLY token (gmail.readonly). The token stays in memory for this browser tab only; AssetsVault
// never stores it, never sends it to a server and never sends, changes or deletes email.
import { Platform } from 'react-native';
import { GmailSource } from '../core/statements';

const CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? '';
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

let current: { token: string; email: string; expiresAt: number } | null = null;

export function gmailConfigured() {
  return Platform.OS === 'web' && !!CLIENT_ID;
}

export function gmailConnection() {
  if (current && Date.now() > current.expiresAt - 60_000) current = null;
  return current ? { email: current.email } : null;
}

export function disconnectGmail() {
  const g = (globalThis as any).google;
  if (current && g?.accounts?.oauth2?.revoke) g.accounts.oauth2.revoke(current.token, () => {});
  current = null;
}

function loadScript(): Promise<void> {
  if ((globalThis as any).google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load Google sign-in. Check your connection.'));
    document.head.appendChild(s);
  });
}

export async function connectGmail(): Promise<{ email: string }> {
  if (!gmailConfigured()) throw new Error('Gmail is not set up for this site yet (see README: Statement agent).');
  await loadScript();
  const token: { access_token: string; expires_in: number } = await new Promise((resolve, reject) => {
    const client = (globalThis as any).google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: (r: any) => (r?.error ? reject(new Error(r.error_description || r.error)) : resolve(r)),
      error_callback: (e: any) => reject(new Error(e?.message || 'Gmail sign-in was closed')),
    });
    client.requestAccessToken({ prompt: '' });
  });
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', { headers: { Authorization: `Bearer ${token.access_token}` } });
  const profile = res.ok ? await res.json() : {};
  current = { token: token.access_token, email: profile.emailAddress ?? 'Gmail', expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000 };
  return { email: current.email };
}

export function gmailSource(): GmailSource | null {
  const c = gmailConnection();
  return c && current ? new GmailSource(current.token, `Gmail (${current.email})`) : null;
}
