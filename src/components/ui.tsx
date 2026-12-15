// Large, elderly-friendly building blocks (min 52px touch targets, 17px+ text).
import { t, tr, trf } from '../lib/i18n';
import { Stack, useIsFocused, useRouter } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleProp, Switch, Text, TextInput, TextProps, TextStyle, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dateInputFormat, formatDate, formatMoney, parseDate } from '../core/util';
import { FONT, SERIF, SIMPLE, useTheme } from '../lib/theme';
import { setWebConfirm } from '../lib/platform';
import { useVault } from '../lib/VaultContext';

export function Screen({ title, children, scroll = true, right, testID }: { title: string; children: React.ReactNode; scroll?: boolean; right?: React.ReactNode; testID?: string }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { touch } = useVault();
  const body = (
    <View style={{ padding: 16, gap: 14, paddingBottom: 40 + insets.bottom, maxWidth: 900, width: '100%', alignSelf: 'center' }}>{children}</View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }} onTouchStart={touch} testID={testID}>
      <Stack.Screen options={{ title: tr(title), headerRight: right ? () => right : undefined }} />
      <HomeBar />
      {scroll ? <ScrollView keyboardShouldPersistTaps="handled">{body}</ScrollView> : body}
    </View>
  );
}

export function Card({ children, style, onPress, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; testID?: string }) {
  const c = useTheme();
  const s: StyleProp<ViewStyle> = [{ backgroundColor: c.card, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: c.border, gap: 8 }, style];
  if (onPress)
    return (
      <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.75 }]} testID={testID}>
        {children}
      </Pressable>
    );
  return (
    <View style={s} testID={testID}>
      {children}
    </View>
  );
}

/** Translates plain text children (a string, or strings and numbers joined) into the chosen language. */
export function trChildren(children: React.ReactNode): React.ReactNode {
  if (typeof children === 'string') return tr(children);
  if (Array.isArray(children)) {
    if (children.every((x) => typeof x === 'string' || typeof x === 'number' || x == null || x === false)) return tr(children.filter((x) => x != null && x !== false).join(''));
    return children.map((x) => (typeof x === 'string' ? tr(x) : x));
  }
  return children;
}

/** A plain Text whose words are translated into the chosen language. */
export function TrText(props: TextProps) {
  return <Text {...props}>{trChildren(props.children)}</Text>;
}

export function T({ children, style, sub, size, bold, color, numberOfLines, testID, raw }: { children: React.ReactNode; style?: StyleProp<TextStyle>; sub?: boolean; size?: number; bold?: boolean; color?: string; numberOfLines?: number; testID?: string; raw?: boolean }) {
  const c = useTheme();
  if (!raw) children = trChildren(children);
  return (
    <Text numberOfLines={numberOfLines} testID={testID} style={[{ color: color ?? (sub ? c.sub : c.text), fontSize: size ?? (sub ? FONT.small : FONT.body), fontWeight: bold ? '700' : '400' }, style]}>
      {children}
    </Text>
  );
}

export function H({ children, testID }: { children: React.ReactNode; testID?: string }) {
  return (
    <T size={FONT.h2} bold testID={testID} style={{ fontFamily: SERIF }}>
      {children}
    </T>
  );
}

export function Btn({ label, onPress, kind = 'primary', icon, disabled, busy, testID, small, accessibilityLabel }: { label: string; accessibilityLabel?: string; onPress: () => unknown; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; icon?: string; disabled?: boolean; busy?: boolean; testID?: string; small?: boolean }) {
  const c = useTheme();
  const [running, setRunning] = React.useState(false);
  const { showToast } = useVault();
  const bg = kind === 'primary' ? c.primary : kind === 'danger' ? c.danger : kind === 'secondary' ? c.chip : 'transparent';
  const fg = kind === 'primary' ? c.primaryText : kind === 'danger' ? '#fff' : c.primary;
  const isBusy = busy || running;
  label = tr(label);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ? tr(accessibilityLabel) : label}
      testID={testID}
      disabled={disabled || isBusy}
      onPress={async () => {
        try {
          setRunning(true);
          await onPress();
        } catch (e: any) {
          showToast(e?.message ?? String(e));
        } finally {
          setRunning(false);
        }
      }}
      style={({ pressed }) => ({ minHeight: small ? (SIMPLE.on ? 50 : 42) : SIMPLE.on ? 62 : 52, paddingHorizontal: small ? 14 : 18, borderRadius: 12, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: disabled ? 0.45 : pressed ? 0.8 : 1, borderWidth: kind === 'ghost' ? 1 : 0, borderColor: c.border })}
    >
      {isBusy ? <ActivityIndicator color={fg} /> : icon ? <Text style={{ fontSize: small ? 16 : 20 }}>{icon}</Text> : null}
      <Text style={{ color: fg, fontSize: small ? FONT.small + 1 : FONT.body, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

export function Row({ children, style, wrap }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; wrap?: boolean }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: wrap ? 'wrap' : 'nowrap' }, style]}>{children}</View>;
}

export function Field({ label, value, onChange, placeholder, multiline, keyboard, secure, testID, hint, autoFocus }: { label: string; value?: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean; keyboard?: 'default' | 'numeric' | 'email-address' | 'phone-pad' | 'url'; secure?: boolean; testID?: string; hint?: string; autoFocus?: boolean }) {
  const c = useTheme();
  label = tr(label);
  return (
    <View style={{ gap: 6 }}>
      <T sub bold raw>
        {label}
      </T>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        value={value ?? ''}
        onChangeText={onChange}
        placeholder={placeholder ? tr(placeholder) : placeholder}
        placeholderTextColor={c.sub}
        multiline={multiline}
        autoFocus={autoFocus}
        keyboardType={keyboard ?? 'default'}
        secureTextEntry={secure}
        autoCapitalize={keyboard === 'email-address' || keyboard === 'url' ? 'none' : 'sentences'}
        style={{ minHeight: multiline ? 90 : 52, borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, fontSize: FONT.body, color: c.text, backgroundColor: c.card, textAlignVertical: multiline ? 'top' : 'center' }}
      />
      {hint ? <T sub>{hint}</T> : null}
    </View>
  );
}

/** Date input in the region's order (DD-MM-YYYY, MM-DD-YYYY or YYYY-MM-DD); stores YYYY-MM-DD. */
export function DateField({ label, value, onChange, testID }: { label: string; value?: string; onChange: (v: string | undefined) => void; testID?: string }) {
  const [text, setText] = React.useState(formatDate(value));
  const [bad, setBad] = React.useState(false);
  React.useEffect(() => setText(formatDate(value)), [value]);
  return (
    <Field
      label={label}
      value={text}
      testID={testID}
      placeholder={dateInputFormat()}
      keyboard="numeric"
      hint={bad ? trf('Use {format}, e.g. {example}', { format: dateInputFormat(), example: formatDate('2024-08-15') }) : undefined}
      onChange={(v) => {
        setText(v);
        if (!v.trim()) {
          setBad(false);
          onChange(undefined);
          return;
        }
        const p = parseDate(v);
        setBad(!p && v.length >= 8);
        if (p) onChange(p);
      }}
    />
  );
}

export function Chips<T extends string>({ label, options, value, onChange, testID }: { label?: string; options: { id: T; label: string }[]; value?: T; onChange: (v: T) => void; testID?: string }) {
  const c = useTheme();
  return (
    <View style={{ gap: 6 }} testID={testID}>
      {label ? (
        <T sub bold>
          {label}
        </T>
      ) : null}
      <Row wrap>
        {options.map((o) => {
          const active = o.id === value;
          return (
            <Pressable
              key={o.id}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              testID={testID ? `${testID}-${o.id}` : undefined}
              onPress={() => onChange(o.id)}
              style={{ paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 22, backgroundColor: active ? c.chipActive : c.chip }}
            >
              <Text style={{ color: active ? c.primaryText : c.text, fontSize: FONT.body - 1, fontWeight: active ? '700' : '500' }}>{tr(o.label)}</Text>
            </Pressable>
          );
        })}
      </Row>
    </View>
  );
}

export function Toggle({ label, value, onChange, testID, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; testID?: string; disabled?: boolean }) {
  return (
    <Row style={{ justifyContent: 'space-between', minHeight: 48 }}>
      <T style={{ flex: 1 }}>{label}</T>
      <Switch value={value} onValueChange={onChange} testID={testID} disabled={disabled} />
    </Row>
  );
}

/** Amounts, or dots for members whose admin chose "hide amounts". */
export function useMoney() {
  const { svc } = useVault();
  const hide = svc.hideValues;
  return (value: number, currency?: string) => (hide ? '•••••' : formatMoney(value, currency));
}

export function Money({ value, currency, size, bold, testID, color }: { value: number; currency?: string; size?: number; bold?: boolean; testID?: string; color?: string }) {
  const money = useMoney();
  return (
    <T size={size} bold={bold} testID={testID} color={color} raw>
      {money(value, currency)}
    </T>
  );
}

/** Net worth month by month as columns, with the first and last month labelled. */
export function TrendChart({ points, testID }: { points: { date: string; value: number }[]; testID?: string }) {
  const c = useTheme();
  const money = useMoney();
  if (points.length < 2) return null;
  const vals = points.map((p) => p.value);
  const max = Math.max(...vals, 0);
  const min = Math.min(...vals, 0);
  const span = Math.max(1, max - min);
  const month = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  return (
    <View testID={testID} style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 4 }}>
        {points.map((p, i) => (
          <View key={p.date} accessibilityLabel={`${month(p.date)}: ${money(p.value)}`} style={{ flex: 1, height: 6 + (Math.abs(p.value) / span) * 110, backgroundColor: p.value < 0 ? c.danger : c.primary, borderRadius: 4, opacity: 0.45 + (0.55 * (i + 1)) / points.length }} />
        ))}
      </View>
      <Row style={{ justifyContent: 'space-between' }}>
        <T sub raw>{month(points[0].date)}</T>
        <T sub raw>{month(points[points.length - 1].date)}</T>
      </Row>
    </View>
  );
}

/** Share of each kind of asset as one stacked bar with a legend (works the same on phones, web and desktop). */
export function AllocationBar({ rows, testID }: { rows: { id: string; label: string; value: number; percent: number }[]; testID?: string }) {
  const c = useTheme();
  const money = useMoney();
  if (!rows.length) return null;
  return (
    <View testID={testID} style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', height: 18, borderRadius: 9, overflow: 'hidden', backgroundColor: c.chip }}>
        {rows.map((r, i) => (
          <View key={r.id} style={{ width: `${r.percent}%`, backgroundColor: c.bar[i % c.bar.length] }} />
        ))}
      </View>
      {rows.map((r, i) => (
        <Row key={r.id} style={{ justifyContent: 'space-between' }}>
          <Row style={{ flex: 1, gap: 8 }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: c.bar[i % c.bar.length] }} />
            <T numberOfLines={1} style={{ flex: 1 }}>{r.label}</T>
          </Row>
          <T bold raw>
            {r.percent}% · {money(r.value)}
          </T>
        </Row>
      ))}
    </View>
  );
}

/** A simple progress bar (0-100). */
export function Progress({ percent, testID }: { percent: number; testID?: string }) {
  const c = useTheme();
  const p = Math.max(0, Math.min(100, percent));
  return (
    <View testID={testID} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(p) }} style={{ height: 12, borderRadius: 6, backgroundColor: c.chip, overflow: 'hidden' }}>
      <View style={{ width: `${p}%`, height: 12, backgroundColor: p >= 100 ? c.ok : c.primary, borderRadius: 6 }} />
    </View>
  );
}

/** "1 doc", "3 docs" (and other counted words). */
export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'warn' | 'danger' | 'ok' }) {
  const c = useTheme();
  const color = tone === 'warn' ? c.warn : tone === 'danger' ? c.danger : tone === 'ok' ? c.ok : c.sub;
  return (
    <View style={{ borderRadius: 8, borderWidth: 1, borderColor: color, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start' }}>
      <Text style={{ color, fontSize: FONT.small - 1, fontWeight: '700' }}>{tr(label)}</Text>
    </View>
  );
}

/** Marks a feature that uses AI, with a short honest note on which AI does what. */
export function AiBadge({ note, testID }: { note: string; testID?: string }) {
  const c = useTheme();
  return (
    <View testID={testID ?? 'ai-badge'} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      <View style={{ borderRadius: 10, backgroundColor: '#5B3FD0', paddingHorizontal: 9, paddingVertical: 3 }}>
        <Text style={{ color: '#FFFFFF', fontSize: FONT.small - 1, fontWeight: '700' }}>{tr('✨ AI-powered')}</Text>
      </View>
      <Text style={{ color: c.sub, fontSize: FONT.small - 1, flexShrink: 1 }}>{tr(note)}</Text>
    </View>
  );
}

export function Bars({ rows }: { rows: { label: string; value: number; sub?: string }[] }) {
  const c = useTheme();
  const money = useMoney();
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <View style={{ gap: 10 }}>
      {rows.map((r, i) => (
        <View key={r.label + i} style={{ gap: 4 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T numberOfLines={1} style={{ flex: 1 }}>
              {r.label}
            </T>
            <T bold raw>{money(r.value)}</T>
          </Row>
          <View style={{ height: 10, backgroundColor: c.chip, borderRadius: 5, overflow: 'hidden' }}>
            <View style={{ width: `${(Math.abs(r.value) / max) * 100}%`, height: 10, backgroundColor: c.bar[i % c.bar.length], borderRadius: 5 }} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Tiny trend chart for value history. */
export function Spark({ values }: { values: number[] }) {
  const c = useTheme();
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 60, gap: 3 }}>
      {values.map((v, i) => (
        <View key={i} style={{ flex: 1, height: 8 + ((v - min) / Math.max(1, max - min)) * 52, backgroundColor: c.primary, borderRadius: 3, opacity: 0.4 + (0.6 * (i + 1)) / values.length }} />
      ))}
    </View>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <Card>
      <T sub>{text}</T>
    </Card>
  );
}

export function Divider() {
  const c = useTheme();
  return <View style={{ height: 1, backgroundColor: c.border }} />;
}

export function useGo() {
  const r = useRouter();
  return (path: string, params?: Record<string, string | undefined>) => r.push({ pathname: path as any, params: params as any });
}

export function Toast() {
  const { toast } = useVault();
  const c = useTheme();
  if (!toast) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', bottom: 30, left: 16, right: 16, alignItems: 'center' }}>
      <View testID="toast" style={{ backgroundColor: c.text, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12, maxWidth: 600 }}>
        <Text style={{ color: c.bg, fontSize: FONT.body }}>{tr(toast)}</Text>
      </View>
    </View>
  );
}

/** In-app confirmation dialog used on web (large buttons; works inside sandboxed previews). */
export function ConfirmHost() {
  const c = useTheme();
  const [req, setReq] = React.useState<{ title: string; message: string; ok: string; resolve: (v: boolean) => void } | null>(null);
  React.useEffect(() => {
    setWebConfirm((title, message, ok) => new Promise((resolve) => setReq({ title, message, ok, resolve })));
    return () => setWebConfirm(null);
  }, []);
  if (!req) return null;
  const done = (v: boolean) => {
    req.resolve(v);
    setReq(null);
  };
  return (
    <Modal transparent visible animationType="fade" onRequestClose={() => done(false)}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <View accessibilityRole="alert" testID="confirm-dialog" style={{ backgroundColor: c.card, borderRadius: 16, padding: 20, gap: 12, width: '100%', maxWidth: 440 }}>
          <Text style={{ color: c.text, fontSize: FONT.h2, fontWeight: '700' }}>{tr(req.title)}</Text>
          <Text style={{ color: c.sub, fontSize: FONT.body }}>{tr(req.message)}</Text>
          <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <Pressable testID="confirm-cancel" accessibilityRole="button" onPress={() => done(false)} style={{ minHeight: 48, paddingHorizontal: 18, borderRadius: 12, justifyContent: 'center', borderWidth: 1, borderColor: c.border }}>
              <Text style={{ color: c.primary, fontSize: FONT.body, fontWeight: '700' }}>{tr('Cancel')}</Text>
            </Pressable>
            <Pressable testID="confirm-ok" accessibilityRole="button" onPress={() => done(true)} style={{ minHeight: 48, paddingHorizontal: 18, borderRadius: 12, justifyContent: 'center', backgroundColor: c.primary }}>
              <Text style={{ color: c.primaryText, fontSize: FONT.body, fontWeight: '700' }}>{tr(req.ok)}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Takes the user straight back to the main page (the family / member tabs), from any depth. */
const homeListeners = new Set<() => void>();
/** The main page subscribes so it can switch back to the Family (consolidated) tab. */
export function onGoHome(fn: () => void) {
  homeListeners.add(fn);
  return () => {
    homeListeners.delete(fn);
  };
}
export function goHome(r: ReturnType<typeof useRouter>) {
  homeListeners.forEach((f) => f());
  if (r.canDismiss()) r.dismissAll();
  else r.replace('/');
}

/** Top bar on every signed-in page: "Go back to main page" (except on the main page) and "Log out". */
export function HomeBar({ home = false }: { home?: boolean }) {
  const c = useTheme();
  const r = useRouter();
  const { signOut, svc } = useVault();
  // Only the page on top shows it, so there is exactly one of each button on screen.
  if (!useIsFocused()) return null;
  return (
    <View style={{ backgroundColor: c.card, borderBottomWidth: 1, borderColor: c.border, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      {home ? (
        <Text numberOfLines={1} style={{ flex: 1, color: c.sub, fontSize: FONT.small }}>
          {t('signedInAs')} {svc.me?.name} ({svc.me?.email})
        </Text>
      ) : (
        <View style={{ flex: 1, alignItems: 'flex-start' }}>
          <Pressable
            testID="go-main-page"
            accessibilityRole="button"
            accessibilityLabel={t('goMain')}
            onPress={() => goHome(r)}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, paddingHorizontal: 14, borderRadius: 23, backgroundColor: c.primary, opacity: pressed ? 0.8 : 1 })}
          >
            <Text style={{ fontSize: 18 }}>🏠</Text>
            <Text style={{ color: c.primaryText, fontSize: 16, fontWeight: '700' }}>{t('goMain')}</Text>
          </Pressable>
        </View>
      )}
      <Pressable
        testID="log-out"
        accessibilityRole="button"
        accessibilityLabel={t('logOut')}
        onPress={() => void signOut()}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 46, paddingHorizontal: 14, borderRadius: 23, borderWidth: 1.5, borderColor: c.danger, backgroundColor: c.card, opacity: pressed ? 0.8 : 1 })}
      >
        <Text style={{ fontSize: 16 }}>🚪</Text>
        <Text style={{ color: c.danger, fontSize: 16, fontWeight: '700' }}>{t('logOut')}</Text>
      </Pressable>
    </View>
  );
}
