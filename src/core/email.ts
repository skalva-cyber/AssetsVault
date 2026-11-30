// Email transports. The app never talks to an email provider without config:
//  - DevMailbox: captures every email so it can be read in the in-app "Dev Mailbox" (default).
//  - ResendTransport: Resend HTTP API (use server-side; in production the Supabase Edge Function
//    `send-email` holds the API key, see supabase/functions/send-email).
//  - EdgeFunctionTransport: calls that Edge Function from the app.
import { EmailAttachment } from './types';

export interface OutgoingEmail {
  to: string[];
  subject: string;
  text: string;
  html: string;
  attachments?: EmailAttachment[];
}

export interface EmailTransport {
  readonly name: string;
  send(msg: OutgoingEmail): Promise<{ id: string }>;
}

export interface CapturedEmail extends OutgoingEmail {
  id: string;
  at: string;
}

export class DevMailbox implements EmailTransport {
  readonly name = 'dev-mailbox';
  messages: CapturedEmail[] = [];
  /** For testing retries: number of upcoming sends that should fail. */
  failNext = 0;
  /** Addresses that bounce permanently (tests). */
  bounce = new Set<string>();
  private listeners = new Set<() => void>();

  constructor(private now: () => number = () => Date.now()) {}

  async send(msg: OutgoingEmail) {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('Simulated provider outage (503)');
    }
    const bounced = msg.to.filter((t) => this.bounce.has(t));
    if (bounced.length) throw new Error(`Bounced: ${bounced.join(', ')}`);
    const id = `dev_${this.messages.length + 1}_${Math.floor(this.now())}`;
    this.messages.push({ ...msg, id, at: new Date(this.now()).toISOString() });
    this.listeners.forEach((l) => l());
    return { id };
  }

  inbox(address: string) {
    return this.messages.filter((m) => m.to.includes(address.toLowerCase()));
  }

  clear() {
    this.messages = [];
    this.listeners.forEach((l) => l());
  }

  subscribe(l: () => void) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export class ResendTransport implements EmailTransport {
  readonly name = 'resend';
  constructor(private apiKey: string, private from: string, private fetchImpl: typeof fetch = (input, init) => fetch(input, init)) {}
  async send(msg: OutgoingEmail) {
    const res = await this.fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: this.from,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        attachments: (msg.attachments ?? []).map((a) => ({ filename: a.filename, content: a.base64 })),
      }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
    const j = await res.json();
    return { id: j.id };
  }
}

export class EdgeFunctionTransport implements EmailTransport {
  readonly name = 'supabase-edge';
  constructor(private functionsUrl: string, private getAccessToken: () => Promise<string | undefined>, private fetchImpl: typeof fetch = (input, init) => fetch(input, init)) {}
  async send(msg: OutgoingEmail) {
    const token = await this.getAccessToken();
    const res = await this.fetchImpl(`${this.functionsUrl}/send-email`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(msg),
    });
    if (!res.ok) throw new Error(`send-email ${res.status}: ${await res.text()}`);
    return res.json();
  }
}
