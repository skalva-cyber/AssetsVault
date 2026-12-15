import { MfaCodeCard } from './Security';
import { realCodeEmail } from '../lib/codeMail';
import React, { useEffect, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { BUILTIN_CATEGORIES } from '../core/categories';
import { seedDemo, seedMillerDemo } from '../core/seed';
import { REGION_CODES, REGIONS, RegionCode } from '../core/region';
import { detectRegionNow } from '../lib/region';
import { Household } from '../core/types';
import { FONT, SERIF, useTheme } from '../lib/theme';
import { cloudConfigured, isDesktop, switchStorage } from '../lib/runtime';
import { useVault } from '../lib/VaultContext';
import { Btn, Card, Chips, Field, H, Row, T, TrText } from './ui';
import { Lang, LANGUAGES, currentLanguage, setDeviceLanguage, tr, trf } from '../lib/i18n';
import { kv } from '../lib/platform';
import * as IMG from './landingImages';
import { isInstalled, isIos, useInstallPrompt } from '../lib/install';

const RELATIONS = ['Husband', 'Wife', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister', 'Other'];

export const DEMO = { email: 'ravi@example.com', passphrase: 'demo-family-2026', family: 'Kumar family' };
/** US visitors get the Miller family sample instead (sample data only). */
export const US_DEMO = { email: 'mike.miller@example.com', family: 'Miller family (sample)' };

function Shell({ children }: { children: React.ReactNode }) {
  const c = useTheme();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ padding: 20, gap: 16, maxWidth: 560, width: '100%', alignSelf: 'center', paddingTop: 48 }} keyboardShouldPersistTaps="handled">
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Logo />
        <T size={FONT.big} bold style={{ fontFamily: SERIF }}>
          AssetsVault
        </T>
        <T sub style={{ textAlign: 'center' }}>
          Your family's assets and documents, safely in one place. Tracking only, no trading.
        </T>
      </View>
      {children}
    </ScrollView>
  );
}

const isGmail = (e: string) => /@(gmail|googlemail)\.com$/i.test(e.trim());

/**
 * Simple sign-in: the only check is a one-time code emailed to the address given (no PIN, no lock
 * screen, no family passphrase). New users either enter fresh details or continue with Google/Gmail.
 */
export function SignIn() {
  const { rt, svc, onOpened, showToast } = useVault();
  const c = useTheme();
  const [step, setStep] = useState<'landing' | 'start' | 'code' | 'mfa' | 'choose' | 'create'>('landing');
  const [factorId, setFactorId] = useState('');
  const [via, setVia] = useState<'email' | 'gmail'>('email');
  const [email, setEmail] = useState('');
  const [gmail, setGmail] = useState('');
  const [code, setCode] = useState('');
  const [households, setHouseholds] = useState<Household[]>([]);
  const [pass, setPass] = useState('');
  const [form, setForm] = useState({ family: '', name: '', relation: 'Husband', mobile: '' });
  // Region of the new vault: suggested from this device (time zone, language) or the site's server, and changeable.
  const [region, setRegion] = useState<{ code: RegionCode; source: 'timezone' | 'language' | 'country' | 'default' | 'manual' } | null>(null);
  useEffect(() => {
    if ((step !== 'create' && step !== 'start') || region) return;
    let live = true;
    void detectRegionNow().then((d) => live && setRegion((r) => r ?? { code: d.region, source: d.source }));
    return () => {
      live = false;
    };
  }, [step]);
  const [regionOpen, setRegionOpen] = useState(false);
  const local = rt?.mode === 'local';
  // Show "Continue with Google" only when Google is switched on in Supabase; otherwise the Gmail code path.
  const [googleOn, setGoogleOn] = useState(false);
  useEffect(() => {
    let live = true;
    void rt?.backend.googleAvailable?.().then((on) => live && setGoogleOn(on));
    return () => {
      live = false;
    };
  }, [rt]);
  const googleReady = !!rt?.backend.signInWithGoogle && googleOn;
  const devCode = rt?.devOtps.get(email.trim().toLowerCase());
  const [realMail, setRealMail] = useState(false);
  useEffect(() => {
    void realCodeEmail().then(setRealMail);
  }, []);

  /** After the email (or Google) sign-in: ask for the authenticator-app code if this person turned it on. */
  const afterSignIn = async () => {
    const st = await rt?.backend.mfaStatus?.().catch(() => null);
    if (st?.needsCode && st.factorId) {
      setFactorId(st.factorId);
      setStep('mfa');
      return;
    }
    await afterVerified(await rt!.backend.myHouseholds());
  };

  /** After the email is verified: open the family vault, or ask for details to create one. */
  const afterVerified = async (hs: Household[]) => {
    setHouseholds(hs);
    if (hs.length === 1 && hs[0].autoKey) {
      await svc.openHousehold(hs[0].id);
      await onOpened();
    } else if (hs.length === 0) setStep('create');
    else setStep('choose');
  };

  // Coming back from Google sign-in on the web: the session is already there.
  useEffect(() => {
    const u = rt?.backend.currentUser();
    if (rt?.mode === 'supabase' && u) {
      setEmail(u.email);
      setVia('gmail');
      void afterSignIn().catch((e: Error) => showToast(e.message));
    }
  }, [rt]);

  const demo = async () => {
    if (!rt) return;
    // First visit on this device: US visitors see the Miller family sample, everyone else the Kumar family.
    const d = await detectRegionNow();
    const us = d.region === 'US';
    const email = us ? US_DEMO.email : DEMO.email;
    await svc.requestOtp(email);
    const hs = await svc.verifyOtp(email, rt.devOtps.get(email)!);
    if (hs.length) await svc.openHousehold(hs[0].id, hs[0].autoKey ? {} : { passphrase: DEMO.passphrase });
    else if (us) {
      await svc.createHousehold({ name: US_DEMO.family, region: 'US', regionSource: d.source, admin: { name: 'Mike Miller', relation: 'Husband', role: 'admin', email, dob: '1982-11-05', mobile: '+1 317 555 0101', ssnLast4: '2231' } });
      await seedMillerDemo(svc);
    } else {
      await svc.createHousehold({ name: DEMO.family, region: 'IN', regionSource: d.source, admin: { name: 'Ravi', relation: 'Husband', role: 'admin', email: DEMO.email, dob: '1976-04-14', mobile: '+91 98480 11111', pan: 'ABCPK1234F' } });
      await seedDemo(svc);
    }
    await onOpened();
  };

  const sendCode = async (kind: 'email' | 'gmail') => {
    const e = (kind === 'gmail' ? gmail : email).trim().toLowerCase();
    setEmail(e);
    if (kind === 'gmail' && !isGmail(e)) throw new Error('Enter a Gmail address (ending in @gmail.com)');
    setVia(kind);
    await svc.requestOtp(e);
    setCode('');
    setStep('code');
  };

  if (step === 'landing') return <Landing onStart={() => setStep('start')} onDemo={local ? demo : undefined} />;

  return (
    <Shell>
      <Btn kind="ghost" icon="🏠" label="Back to home page" onPress={() => setStep('landing')} testID="back-to-landing" />
      {step === 'start' && (
        <>
          <Card>
            <H>Sign in or create your family vault</H>
            <T sub>Enter your email. We'll send a 6-digit code to it to confirm it's you. No password or PIN needed.</T>
            <Field label="Email address" value={email} onChange={setEmail} keyboard="email-address" testID="email-input" placeholder="you@example.com" />
            <Btn testID="send-code" label="Email me a code" onPress={() => sendCode('email')} />
            {region ? (
              <Pressable onPress={() => setRegionOpen((o) => !o)} testID="region-pill" accessibilityRole="button" style={{ alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, borderWidth: 1, borderColor: c.border }}>
                <T raw>{`${REGIONS[region.code].flag} ${trf('{region}: {currency}, {format}', { region: tr(REGIONS[region.code].label), currency: REGIONS[region.code].currency, format: REGIONS[region.code].dateFormat })} · ${tr('Change')}`}</T>
              </Pressable>
            ) : null}
            {regionOpen ? (
              <Chips
                label="Where does your family live?"
                options={REGION_CODES.map((r) => ({ id: r, label: `${REGIONS[r].flag} ${REGIONS[r].label}` }))}
                value={region?.code}
                onChange={(v) => {
                  setRegion({ code: v as RegionCode, source: 'manual' });
                  setRegionOpen(false);
                }}
                testID="signin-region"
              />
            ) : null}
          </Card>
          {isDesktop() && cloudConfigured() ? (
            <Card testID="storage-choice">
              {rt?.storage === 'laptop' ? (
                <>
                  <H>💻 Your data stays on this laptop</H>
                  <T sub>Everything you add is kept on this computer, encrypted. When you want it on the web too, press Upload to web (Settings &gt; Data): it creates your web account and emails you the link.</T>
                  <Btn kind="ghost" small label="Use my web account instead" onPress={() => switchStorage('web')} testID="use-web-account" />
                </>
              ) : (
                <>
                  <H>🌐 Using your web account</H>
                  <T sub>This app is showing the family saved in your web account.</T>
                  <Btn kind="ghost" small label="Keep data on this laptop instead" onPress={() => switchStorage('laptop')} testID="use-laptop" />
                </>
              )}
            </Card>
          ) : null}
          <Card>
            <H>Or continue with Google</H>
            {googleReady ? (
              <>
                <T sub>Use your Gmail / Google account. Your name and email come from Google.</T>
                <Btn
                  testID="google-signin"
                  kind="secondary"
                  icon="🇬"
                  label="Continue with Google"
                  onPress={async () => {
                    const u = await rt!.backend.signInWithGoogle!();
                    if (u) {
                      setEmail(u.email);
                      setVia('gmail');
                      await afterSignIn();
                    }
                  }}
                />
              </>
            ) : (
              <>
                <T sub>Use your existing Gmail account. We'll email a code to your Gmail inbox to confirm it.</T>
                <Field label="Gmail address" value={gmail} onChange={setGmail} keyboard="email-address" testID="gmail-input" placeholder="yourname@gmail.com" />
                <Btn testID="gmail-continue" kind="secondary" icon="✉️" label="Continue with Gmail" onPress={() => sendCode('gmail')} />
              </>
            )}
          </Card>
          {local && realMail ? (
            <Card>
              <T bold>Email sign-in</T>
              <T sub>Your data stays on this device. Sign-in codes are emailed to your real inbox; change alerts and quarterly reports go to the in-app mailbox.</T>
            </Card>
          ) : null}
          {local && !realMail ? (
            <Card>
              <T bold>Offline demo mode</T>
              <T sub>No cloud account is set up yet, so data stays on this device and every email (sign-in codes, change alerts, quarterly reports) goes to the in-app mailbox. Add Supabase keys to send real emails (see README).</T>
            </Card>
          ) : null}
        </>
      )}
      {step === 'code' && (
        <Card>
          <H>Check your email</H>
          <T sub>We sent a 6-digit code to {email.trim().toLowerCase()}. It expires in 10 minutes.</T>
          {local && realMail ? <T sub testID="spam-hint">Not in your inbox? Check your Spam or Junk folder.</T> : null}
          {local && devCode ? <T testID="dev-code">Code (offline demo mailbox): {devCode}</T> : null}
          <Field label="6-digit code" value={code} onChange={setCode} keyboard="numeric" testID="code-input" autoFocus />
          <Btn
            testID="verify-code"
            label="Verify and continue"
            onPress={async () => {
              await svc.verifyOtp(email, code);
              await afterSignIn();
            }}
          />
          <Btn kind="ghost" label="Send a new code" onPress={() => sendCode(via)} />
          <Btn kind="ghost" label="Use a different email" onPress={() => setStep('start')} />
        </Card>
      )}
      {step === 'mfa' && <MfaCodeCard factorId={factorId} onDone={async () => afterVerified(await rt!.backend.myHouseholds())} />}
      {step === 'choose' && (
        <>
          {households.map((h) => (
            <Card key={h.id}>
              <H>{h.name}</H>
              {h.autoKey ? null : <Field label="Family passphrase (older vaults only)" value={pass} onChange={setPass} secure testID="passphrase-input" />}
              <Btn
                testID="open-household"
                label="Open"
                onPress={async () => {
                  await svc.openHousehold(h.id, h.autoKey ? {} : { passphrase: pass });
                  await onOpened();
                }}
              />
            </Card>
          ))}
          <Btn kind="ghost" label="Create a different family vault" onPress={() => setStep('create')} />
        </>
      )}
      {step === 'create' && (
        <Card>
          <H>Create your family vault</H>
          <T sub>
            {via === 'gmail' ? 'Signed in with your Gmail account' : 'Email verified'}: {email.trim().toLowerCase()}. Fill in your details to finish.
          </T>
          <Field label="Your full name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} testID="your-name" />
          <Chips label="Relation" options={['Self', ...RELATIONS].map((r) => ({ id: r, label: r }))} value={form.relation} onChange={(v) => setForm({ ...form, relation: v })} testID="your-relation" />
          <Field label="Mobile (optional)" value={form.mobile} onChange={(v) => setForm({ ...form, mobile: v })} keyboard="phone-pad" />
          <Field label="Family name" value={form.family} onChange={(v) => setForm({ ...form, family: v })} testID="family-name" placeholder="e.g. Kumar family" />
          <Chips
            label="Where does your family live?"
            options={REGION_CODES.map((r) => ({ id: r, label: `${REGIONS[r].flag} ${REGIONS[r].label}` }))}
            value={region?.code}
            onChange={(v) => setRegion({ code: v as RegionCode, source: 'manual' })}
            testID="new-region"
          />
          {region ? (
            <T sub testID="new-region-hint">
              {trf(region.source === 'manual' ? '{currency} amounts, dates as {format}. You can change this later in Settings.' : 'Suggested from this device: {currency} amounts, dates as {format}. You can change this later in Settings.', { currency: REGIONS[region.code].currency, format: REGIONS[region.code].dateFormat })}
            </T>
          ) : null}
          <Btn
            testID="create-household"
            label="Create family vault"
            onPress={async () => {
              if (!form.name.trim()) throw new Error('Enter your name');
              await svc.createHousehold({ name: form.family || `${form.name.trim().split(' ').pop()} family`, region: region?.code ?? 'GLOBAL', regionSource: region?.source ?? 'default', admin: { name: form.name.trim(), relation: form.relation || 'Self', role: 'admin', email: email.trim().toLowerCase(), mobile: form.mobile || undefined } });
              showToast('Family vault created');
              await onOpened();
            }}
          />
        </Card>
      )}
    </Shell>
  );
}


function Logo({ size = 44 }: { size?: number }) {
  const c = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#164A32', alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.46, height: size * 0.46, borderRadius: 4, borderWidth: 2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: size * 0.12, height: size * 0.12, borderRadius: size, backgroundColor: c.accent }} />
      </View>
    </View>
  );
}

function catLabel(id: string) {
  return BUILTIN_CATEGORIES.find((x) => x.id === id)?.label ?? id;
}

const GROUPS: { title: string; image: string; ids: string[]; docs: string }[] = [
  { title: 'Real Estate & Land', image: IMG.land, ids: ['land', 'agri_land', 'apartment', 'house'], docs: 'Sale deed · Encumbrance · Patta' },
  { title: 'Valuables & Heirlooms', image: IMG.valuables, ids: ['jewelry', 'diamond', 'antique', 'watch', 'locker', 'cash'], docs: 'Hallmark · Diamond certificate · Invoice · Locker agreement' },
  { title: 'Banking & Investments', image: IMG.banking, ids: ['bank', 'demat', 'loan_individual', 'loan_company', 'liability'], docs: 'Passbook · CML · Promissory note · Loan sanction letter' },
  { title: 'Mobility & Protection', image: IMG.mobility, ids: ['vehicle', 'term_insurance', 'life_insurance', 'accident_insurance'], docs: 'RC · Policy document · PUC' },
];

/** Public home page shown before signing in (layout follows the supplied design). */
export function Landing({ onStart, onDemo }: { onStart: () => void; onDemo?: () => Promise<void> }) {
  const c = useTheme();
  const { width } = useWindowDimensions();
  const wide = width >= 820;
  // Big office / desktop monitors: use more of the screen instead of a narrow centre column.
  const xl = width >= 1500;
  const pad = width < 420 ? 16 : xl ? 48 : 28;
  // Scales with the window: wider screens get a wider page and a bigger headline.
  const headline = xl ? Math.min(84, Math.round(width / 30)) : wide ? 52 : width < 420 ? 34 : 42;
  const maxW = xl ? Math.min(1900, Math.round(width * 0.84)) : 1040;
  const serif = { fontFamily: SERIF, color: c.text, fontWeight: '700' as const };
  const tag = (label: string) => (
    <View key={label} style={{ backgroundColor: c.tag, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 }}>
      <TrText style={{ color: c.tagText, fontSize: FONT.small }}>{label}</TrText>
    </View>
  );
  const install = useInstallPrompt();
  const [lang, setLang] = useState<Lang>(currentLanguage());
  const ids = new Set(BUILTIN_CATEGORIES.map((x) => x.id));
  const count = BUILTIN_CATEGORIES.length;
  return (
    <ScrollView testID="landing" style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ paddingBottom: 48 }}>
      <View style={{ maxWidth: maxW, width: '100%', alignSelf: 'center', paddingHorizontal: pad, gap: xl ? 36 : 28 }}>
        {/* Top bar */}
        <Row style={{ justifyContent: 'space-between', paddingTop: 18 }}>
          <Row style={{ gap: 10 }}>
            <Logo size={38} />
            <TrText style={[serif, { fontSize: 21 }]}>AssetsVault</TrText>
          </Row>
          <Pressable testID="landing-signin" accessibilityRole="button" onPress={onStart} style={{ borderWidth: 1, borderColor: c.border, backgroundColor: c.card, borderRadius: 12, paddingHorizontal: 20, minHeight: 44, justifyContent: 'center' }}>
            <TrText style={{ color: c.text, fontSize: FONT.body, fontWeight: '600' }}>Sign in</TrText>
          </Pressable>
        </Row>

        <LanguagePicker lang={lang} onChange={setLang} />

        {/* Hero */}
        <View style={{ flexDirection: wide ? 'row' : 'column', gap: 28, alignItems: wide ? 'center' : 'stretch', paddingTop: wide ? 24 : 4 }}>
          <View style={{ flex: wide ? 1 : undefined, gap: 18 }}>
            <Row wrap style={{ gap: 8 }}>
              <View style={{ backgroundColor: '#F0C98A', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 }}>
                <TrText style={{ color: '#3A2A10', fontSize: FONT.small, fontWeight: '600' }}>Private family vault</TrText>
              </View>
              <View testID="hero-ai" style={{ backgroundColor: '#5B3FD0', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 }}>
                <TrText style={{ color: '#FFFFFF', fontSize: FONT.small, fontWeight: '700' }}>✨ AI fills in the forms for you</TrText>
              </View>
            </Row>
            <TrText accessibilityRole="header" style={[serif, { fontSize: headline, lineHeight: headline * 1.08 }]}>Every asset your family owns. Every paper that proves it.</TrText>
            <TrText style={{ color: c.sub, fontSize: xl ? FONT.body + 4 : FONT.body + 1, lineHeight: xl ? 31 : 27 }}>
              Lands, homes, bank accounts, jewelry, lockers, policies, recorded per family member, with deeds and certificates stored safely beside them. Tracking only; no money ever moves.
            </TrText>
            <Row wrap style={{ gap: 12 }}>
              <Pressable testID="landing-create" accessibilityRole="button" onPress={onStart} style={{ backgroundColor: '#164A32', borderRadius: 12, paddingHorizontal: 24, minHeight: 52, justifyContent: 'center' }}>
                <TrText style={{ color: '#FFFFFF', fontSize: FONT.body, fontWeight: '700' }}>Create your family vault</TrText>
              </Pressable>
              {onDemo ? (
                <Pressable testID="demo-button" accessibilityRole="button" onPress={() => void onDemo()} style={{ borderWidth: 1, borderColor: c.border, backgroundColor: c.card, borderRadius: 12, paddingHorizontal: 20, minHeight: 52, justifyContent: 'center' }}>
                  <TrText style={{ color: c.text, fontSize: FONT.body, fontWeight: '600' }}>Try the demo family</TrText>
                </Pressable>
              ) : null}
              {install ? (
                <Pressable testID="install-app" accessibilityRole="button" onPress={() => void install()} style={{ borderWidth: 1, borderColor: c.border, backgroundColor: c.card, borderRadius: 12, paddingHorizontal: 20, minHeight: 52, justifyContent: 'center' }}>
                  <TrText style={{ color: c.text, fontSize: FONT.body, fontWeight: '600' }}>⬇️ Install the app</TrText>
                </Pressable>
              ) : null}
            </Row>
            {!install && isIos() && !isInstalled() ? <TrText style={{ color: c.sub, fontSize: FONT.small }}>To install on iPhone: tap Share, then "Add to Home Screen".</TrText> : null}
            {onDemo ? <TrText style={{ color: c.sub, fontSize: FONT.small }}>Your data is stored only on this device. Nothing is sent to a server.</TrText> : null}
          </View>
          {/* The illustrations are 436 px wide: on big screens keep them near that size so they stay sharp. */}
          <View style={{ flex: wide && !xl ? 1 : undefined, width: xl ? 500 : undefined, paddingBottom: 40 }}>
            <View style={{ borderRadius: 24, overflow: 'hidden', backgroundColor: c.heroBg }}>
              <Image source={{ uri: IMG.land }} accessibilityLabel="Illustration of family land, a house and an apartment" style={{ width: '100%', aspectRatio: 436 / 329 }} resizeMode="cover" />
            </View>
            {/* Joint-ownership card */}
            <View style={{ position: 'absolute', right: wide ? -12 : 12, bottom: 0, width: 250, maxWidth: '86%', backgroundColor: c.card, borderRadius: 16, padding: 14, gap: 8, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 4 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <TrText style={{ color: c.text, fontSize: FONT.body, fontWeight: '700' }}>Ancestral land</TrText>
                <TrText style={{ color: c.accent, fontSize: FONT.body, fontWeight: '700' }}>₹48,00,000</TrText>
              </Row>
              <View style={{ flexDirection: 'row', height: 7, borderRadius: 4, overflow: 'hidden' }}>
                <View style={{ flex: 1, backgroundColor: '#164A32' }} />
                <View style={{ flex: 1, backgroundColor: '#C08A2E' }} />
              </View>
              <Row style={{ justifyContent: 'space-between' }}>
                <TrText style={{ color: c.sub, fontSize: 13 }}>Ravi 50%</TrText>
                <TrText style={{ color: c.sub, fontSize: 13 }}>Lakshmi 50%</TrText>
              </Row>
              <TrText style={{ color: c.text, fontSize: 13, fontWeight: '600' }}>✓ Sale deed & EC on file</TrText>
            </View>
          </View>
        </View>

        {/* Categories */}
        <View style={{ gap: 8, paddingTop: 12 }}>
          <TrText accessibilityRole="header" style={[serif, { fontSize: xl ? Math.round(headline * 0.62) : wide ? 34 : 28 }]}>{count} kinds of assets, one vault</TrText>
          <TrText style={{ color: c.sub, fontSize: FONT.body }}>Each category knows which papers matter, so AssetsVault can flag what's missing. You can add your own categories too.</TrText>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 20 }}>
          {GROUPS.map((g) => (
            <View key={g.title} testID={`landing-group-${g.title.split(' ')[0]}`} style={{ flexGrow: 1, flexBasis: xl ? 300 : wide ? 420 : 300, maxWidth: xl ? 500 : undefined, backgroundColor: c.card, borderRadius: 20, borderWidth: 1, borderColor: c.border, overflow: 'hidden' }}>
              <Image source={{ uri: g.image }} accessibilityLabel={`${g.title} illustration`} style={{ width: '100%', aspectRatio: 436 / 329, backgroundColor: c.heroBg }} resizeMode="cover" />
              <View style={{ padding: 18, gap: 10 }}>
                <TrText style={[serif, { fontSize: 21 }]}>{g.title}</TrText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{g.ids.filter((i) => ids.has(i)).map((i) => tag(catLabel(i)))}</View>
                <TrText style={{ color: c.sub, fontSize: FONT.small }}>📄 {g.docs}</TrText>
              </View>
            </View>
          ))}
        </View>

        {/* Feature tiles */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
          {[
            ['👥', 'A tab for each member', 'Husband, wife, children, parents. Joint assets split by ownership share.'],
            ['🔐', 'Document vault', 'Deeds, passbooks, RCs and policies stored privately and encrypted; missing papers flagged.'],
            ['📊', 'Family net worth', 'One consolidated view, joint assets counted once.'],
          ].map(([i, t, d]) => (
            <View key={t} style={{ flexGrow: 1, flexBasis: 240, backgroundColor: c.card, borderRadius: 18, borderWidth: 1, borderColor: c.border, padding: 20, gap: 8 }}>
              <TrText style={{ fontSize: 24 }}>{i}</TrText>
              <TrText style={[serif, { fontSize: 19 }]}>{t}</TrText>
              <TrText style={{ color: c.sub, fontSize: FONT.body - 1, lineHeight: 23 }}>{d}</TrText>
            </View>
          ))}
        </View>
        {/* How AI helps */}
        <View testID="landing-ai" style={{ gap: 8, paddingTop: 12 }}>
          <View style={{ alignSelf: 'flex-start', backgroundColor: '#5B3FD0', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 }}>
            <TrText style={{ color: '#FFFFFF', fontSize: FONT.small, fontWeight: '700' }}>✨ AI-powered</TrText>
          </View>
          <TrText accessibilityRole="header" style={[serif, { fontSize: xl ? Math.round(headline * 0.62) : wide ? 34 : 28 }]}>How AI helps</TrText>
          <TrText style={{ color: c.sub, fontSize: FONT.body }}>AI does the typing and reading for you. You check, then save. AI never changes a figure without your OK.</TrText>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
          {[
            ['🎤', 'Say it', 'Speak one sentence. Speech recognition turns it into text, an AI model on your device works out the kind of asset, and the form fills itself.'],
            ['📷', 'Snap a document', 'Photograph a deed, RC or policy. Neural-network OCR (Tesseract) reads it on your phone and the AI picks the document type and fills the details.'],
            ['🤖', 'Statement agent', 'An AI agent reads bank and broker statement emails, matches each to the right account and proposes the new balance for you to approve.'],
            ['🛡️', 'AI you can trust', "Models from Microsoft, OpenAI and Anthropic only. Every AI answer is checked against your own data. Online AI (Claude or GitHub Models) is optional; nothing is stored."],
            ['🛠️', 'Built with AI', 'AssetsVault was designed, coded, tested and translated into 10 languages with Claude Code by Anthropic.'],
          ].map(([i, t, d]) => (
            <View key={t} testID={`landing-ai-${t.split(' ')[0]}`} style={{ flexGrow: 1, flexBasis: 240, backgroundColor: c.card, borderRadius: 18, borderWidth: 1, borderColor: '#5B3FD0', padding: 20, gap: 8 }}>
              <TrText style={{ fontSize: 24 }}>{i}</TrText>
              <TrText style={[serif, { fontSize: 19 }]}>{t}</TrText>
              <TrText style={{ color: c.sub, fontSize: FONT.body - 1, lineHeight: 23 }}>{d}</TrText>
            </View>
          ))}
        </View>
        <TrText style={{ color: c.sub, fontSize: FONT.small, textAlign: 'center' }}>Tracking only. No trading, payments or money movement. Emails go to every family member whenever something changes.</TrText>
        {/* Contact */}
        <View testID="landing-contact" style={{ alignItems: 'center', gap: 4, paddingTop: 8, paddingBottom: 12, borderTopWidth: 1, borderTopColor: c.border, marginTop: 8 }}>
          <TrText style={{ color: c.text, fontSize: FONT.body, fontWeight: '700', textAlign: 'center', paddingTop: 14 }}>Have any questions? Contact</TrText>
          <Text style={{ color: c.text, fontSize: FONT.body, textAlign: 'center' }}>Srinivas Kalva</Text>
          <Text
            testID="contact-email"
            accessibilityRole="link"
            onPress={() => void Linking.openURL('mailto:skalva@gmail.com?subject=AssetsVault%20question')}
            style={{ color: c.primary, fontSize: FONT.body, textDecorationLine: 'underline', textAlign: 'center' }}
          >
            skalva@gmail.com
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

/** Language choice before signing in; remembered on this device. */
function LanguagePicker({ lang, onChange }: { lang: Lang; onChange: (l: Lang) => void }) {
  const c = useTheme();
  const setLang = onChange;
  return (
    <View testID="landing-language" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      <Text style={{ color: c.sub, fontSize: FONT.small, alignSelf: 'center' }}>🌐</Text>
      {LANGUAGES.map((l) => (
        <Pressable
          key={l.id}
          testID={`landing-lang-${l.id}`}
          accessibilityRole="button"
          onPress={() => {
            setDeviceLanguage(l.id);
            setLang(l.id);
            void kv.set(DEVICE_LANG_KEY, l.id);
          }}
          style={{ borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: lang === l.id ? c.primary : c.border, backgroundColor: lang === l.id ? c.primary : 'transparent' }}
        >
          <Text style={{ fontSize: FONT.small, color: lang === l.id ? c.primaryText : c.text }}>{l.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
export const DEVICE_LANG_KEY = 'av.deviceLanguage';
