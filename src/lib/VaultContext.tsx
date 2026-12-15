import { runMaturityEmails } from '../core/reminders';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { VaultService } from '../core/service';
import { deviceId, deviceLabel, lockEnabled } from './deviceLock';
import { clearPin, clearSession, createRuntime, restoreSession, Runtime, saveSession } from './runtime';

/**
 * Simple sign-in: an emailed code (plus the authenticator-app code for people who turned on 2-step sign-in).
 * 'locked' = signed in on this device, waiting for the optional fingerprint / face check.
 */
export type Stage = 'loading' | 'signedOut' | 'locked' | 'ready';

interface Ctx {
  rt: Runtime | null;
  svc: VaultService;
  rev: number;
  stage: Stage;
  setStage: (s: Stage) => void;
  /** Call after a household is opened or created. */
  onOpened: () => Promise<void>;
  signOut: () => Promise<void>;
  touch: () => void;
  toast: string | null;
  showToast: (msg: string) => void;
}

const VaultCtx = createContext<Ctx | null>(null);

const placeholder = new VaultService({ backend: null as any, mail: null as any });

export function VaultProvider({ children }: { children: React.ReactNode }) {
  const [rt, setRt] = useState<Runtime | null>(null);
  const [rev, setRev] = useState(0);
  const [stage, setStage] = useState<Stage>('loading');
  const [toast, setToast] = useState<string | null>(null);
  const last = useRef(Date.now());
  const toastTimer = useRef<any>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let r: Runtime;
      try {
        r = await createRuntime();
      } catch (e: any) {
        // e.g. the laptop vault could not be unlocked: say so instead of showing an empty vault.
        console.error(e);
        if (typeof window !== 'undefined' && typeof window.alert === 'function') window.alert(e?.message ?? String(e));
        return;
      }
      r.svc.onChange = () => setRev((x) => x + 1);
      r.mailbox?.subscribe(() => setRev((x) => x + 1));
      if (cancelled) return;
      setRt(r);
      const ok = await restoreSession(r);
      if (ok) void rememberDevice(r);
      setStage(ok ? ((await lockEnabled()) ? 'locked' : 'ready') : 'signedOut');
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Background jobs: email batching/retries, quarterly schedule, reminders, bin purge.
  useEffect(() => {
    if (!rt || stage !== 'ready') return;
    const svc = rt.svc;
    void svc.purgeBin().catch(() => {});
    void svc.runExpiryReminders().catch(() => {});
    // Deposits, CDs and policies that mature today: one email each with a link to the Maturity action card.
    void runMaturityEmails(svc).catch(() => {});
    const i = setInterval(() => void svc.tick().catch((e) => console.warn('tick', e)), 5000);
    return () => clearInterval(i);
  }, [rt, stage]);

  // Send any grouped alerts straight away when the app goes to the background.
  useEffect(() => {
    if (stage !== 'ready') return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') void rt?.svc.flushAll();
    });
    return () => sub.remove();
  }, [stage, rt]);

  const touch = useCallback(() => {
    last.current = Date.now();
  }, []);

  const value: Ctx = {
    rt,
    svc: rt?.svc ?? placeholder,
    rev,
    stage,
    setStage,
    onOpened: async () => {
      if (!rt) return;
      await saveSession(rt);
      last.current = Date.now();
      void rememberDevice(rt);
      setStage('ready');
    },
    signOut: async () => {
      if (!rt) return;
      // Leave the app screens first, so none of them renders while the vault is being closed.
      setStage('signedOut');
      await new Promise((r) => setTimeout(r, 0));
      await rt.svc.signOut();
      await clearSession();
      await clearPin();
      setStage('signedOut');
    },
    touch,
    toast,
    showToast: (msg) => {
      setToast(msg);
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(null), 3500);
    },
  };
  return <VaultCtx.Provider value={value}>{children}</VaultCtx.Provider>;
}

/** Adds this device to the member's sign-in history (Settings > Security). */
async function rememberDevice(rt: Runtime) {
  try {
    await rt.svc.recordDevice(await deviceId(), deviceLabel());
  } catch {
    /* not important enough to bother anyone */
  }
}

export function useVault() {
  const c = useContext(VaultCtx);
  if (!c) throw new Error('useVault outside provider');
  return c;
}
