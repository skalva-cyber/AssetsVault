// Home: one tab per family member plus the consolidated "Family" tab. Swipe or tap to switch.
import { Stack } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, PanResponder, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { AllocationBar, Badge, Bars, Btn, Card, H, HomeBar, Money, onGoHome, plural, Progress, Row, T, TrendChart, useGo, useMoney } from '../components/ui';
import { seedDemo } from '../core/seed';
import { kindLabel } from '../core/service';
import { collectHoldings, dayChange, formatPrice } from '../core/stocks';
import { getQuotes, QuoteResult } from '../lib/quotes';
import { confirmAsync } from '../lib/platform';
import { Member } from '../core/types';
import { daysBetween, formatDate, formatMoney, istDateString, mask } from '../core/util';
import { t, tr, trf } from '../lib/i18n';
import { FONT, useTheme } from '../lib/theme';
import { useVault } from '../lib/VaultContext';

export default function Home() {
  const { svc, touch, rt } = useVault();
  const c = useTheme();
  const go = useGo();
  const lang = svc.household?.settings.language ?? 'en';
  const members = svc.visibleMembers();
  const isAdmin = svc.me?.role === 'admin';
  const tabs = useMemo(
    () => [{ id: 'family', label: `👪 ${t('family', lang)}` }, { id: 'stocks', label: '📈 Stocks' }, ...members.map((m) => ({ id: m.id, label: m.name }))],
    [members.map((m) => m.id + m.name).join(), lang],
  );
  const [tab, setTab] = useState(isAdmin || members.length > 1 ? 'family' : svc.me!.id);
  useEffect(() => onGoHome(() => setTab(isAdmin || members.length > 1 ? 'family' : svc.me!.id)), [isAdmin, members.length]);
  const idx = Math.max(0, tabs.findIndex((x) => x.id === tab));
  const idxRef = useRef(idx);
  idxRef.current = idx;
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 30 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
        onPanResponderRelease: (_, g) => {
          const i = idxRef.current + (g.dx < -60 ? 1 : g.dx > 60 ? -1 : 0);
          const ts = tabsRef.current;
          if (i >= 0 && i < ts.length) setTab(ts[i].id);
        },
      }),
    [],
  );
  const member = members.find((m) => m.id === tab);
  // Laptops and big screens: wider page with two columns on the Family tab.
  const wide = useWindowDimensions().width >= 1100;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }} onTouchStart={touch}>
      <Stack.Screen
        options={{
          title: svc.household?.name ?? 'AssetsVault',
          headerRight: () => (
            <Row style={{ gap: 4, marginRight: 8 }}>
              <HeaderIcon label="🔍" onPress={() => go('/search')} testID="nav-search" />
              {rt?.mode === 'local' ? <HeaderIcon label="📬" accessibilityLabel="Sample emails" onPress={() => go('/mailbox')} testID="nav-mailbox" /> : null}
              <HeaderIcon label="⚙️" onPress={() => go('/settings')} testID="nav-settings" />
            </Row>
          ),
        }}
      />
      <HomeBar home />
      <View style={{ borderBottomWidth: 1, borderColor: c.border, backgroundColor: c.card }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 10, paddingVertical: 10, gap: 8 }}>
          {tabs.map((x) => {
            const active = x.id === tab;
            return (
              <Pressable key={x.id} testID={`tab-${x.label.replace(/[^A-Za-z]/g, '')}`} accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={() => setTab(x.id)} style={{ paddingHorizontal: 18, minHeight: 46, justifyContent: 'center', borderRadius: 23, backgroundColor: active ? c.chipActive : c.chip }}>
                <Text style={{ fontSize: FONT.body, fontWeight: '700', color: active ? c.primaryText : c.text }}>{tr(x.label)}</Text>
              </Pressable>
            );
          })}
          {isAdmin ? (
            <Pressable testID="add-member-tab" onPress={() => go('/member/edit')} style={{ paddingHorizontal: 18, minHeight: 46, justifyContent: 'center', borderRadius: 23, borderWidth: 1, borderColor: c.border }}>
              <Text style={{ fontSize: FONT.body, fontWeight: '700', color: c.primary }}>+ {tr('Member')}</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>
      <ScrollView {...pan.panHandlers} keyboardShouldPersistTaps="handled">
        <View style={{ padding: 16, gap: 14, paddingBottom: 60, maxWidth: wide ? 1280 : 900, width: '100%', alignSelf: 'center' }}>
          {member ? <MemberTab member={member} /> : tab === 'stocks' ? <StocksTab /> : <FamilyTab wide={wide} />}
        </View>
      </ScrollView>
    </View>
  );
}

function HeaderIcon({ label, onPress, testID, accessibilityLabel }: { label: string; onPress: () => void; testID?: string; accessibilityLabel?: string }) {
  return (
    <Pressable onPress={onPress} testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={{ padding: 8, minWidth: 44, alignItems: 'center' }}>
      <Text style={{ fontSize: 22 }}>{label}</Text>
    </Pressable>
  );
}

function Shortcuts() {
  const go = useGo();
  const { svc } = useVault();
  const lang = svc.household?.settings.language ?? 'en';
  const items: [string, string, string][] = [
    ['📋', t('docChecklist', lang), '/checklist'],
    ['⏰', t('reminders', lang), '/reminders'],
    ['📤', t('exportImport', lang), '/exports'],
    ['📊', t('quarterly', lang), '/reports'],
    ['🤖', t('statementAgent', lang), '/statements'],
    ['🖼️', 'Jewellery & watch gallery', '/gallery'],
    ['📑', 'Net worth statement', '/exports'],
    ['🗑️', t('recentlyDeleted', lang), '/bin'],
    ['🕘', t('activityLog', lang), '/activity'],
  ];
  return (
    <Row wrap>
      {items.map(([i, l, p]) => (
        <View key={p} style={{ flexGrow: 1, flexBasis: 150 }}>
          <Btn kind="secondary" icon={i} label={l} onPress={() => go(p)} testID={`go-${p.slice(1)}`} />
        </View>
      ))}
    </Row>
  );
}

function FamilyTab({ wide }: { wide: boolean }) {
  const { svc } = useVault();
  const go = useGo();
  const money = useMoney();
  const lang = svc.household?.settings.language ?? 'en';
  const cons = svc.consolidated();
  const reminders = svc.reminders(60).slice(0, 4);
  const approvals = svc.pendingApprovals();
  const failed = svc.me?.role === 'admin' ? svc.failedEmails() : [];
  const simple = !!svc.household?.settings.simple;
  const series = svc.netWorthSeries(12);
  const firstReal = series.findIndex((p) => p.gross > 0 || p.debts > 0);
  const shown = firstReal < 0 ? [] : series.slice(firstReal);
  // Change since the end of the last quarter (rebuilt from value history).
  const q = series.length >= 4 ? series[series.length - 1 - ((svc.now().getUTCMonth() % 3) + 1)] : undefined;
  const change = q && q.gross > 0 ? cons.total - q.value : null;
  const stock = svc.stockSummary();
  const [showZero, setShowZero] = useState(false);
  const left = (
    <>
      <Card testID="family-networth">
        <T sub bold>
          {t('netWorth', lang)} – {t('family', lang)} ({t('consolidated', lang)})
        </T>
        <Money value={cons.total} size={FONT.big} bold testID="family-total" />
        {change != null ? (
          <T sub bold color={change >= 0 ? '#1E7B34' : '#B3261E'} testID="change-since-quarter" raw>
            {change >= 0 ? '▲' : '▼'} {money(Math.abs(change))} {tr('since the end of last quarter')}
          </T>
        ) : null}
        {cons.debts ? (
          <T sub testID="assets-minus-debts" raw>
            {tr('Owned')} {money(cons.gross)} − {tr('owed')} {money(cons.debts)}
          </T>
        ) : null}
        <T sub>
          {cons.assetCount} assets · joint assets counted once, split by ownership % · insurance cover {money(cons.insuranceCover)} (not counted)
        </T>
      </Card>
      {approvals.length ? (
        <Card onPress={() => go('/settings')}>
          <T bold>⚠️ {approvals.length} delete request(s) waiting for a second admin</T>
        </Card>
      ) : null}
      {failed.length ? (
        <Card onPress={() => go('/settings')}>
          <T bold color="#B3261E">✉️ {failed.length} email(s) failed after 3 retries. Tap to review.</T>
        </Card>
      ) : null}
      <EasyStart />
      <Btn icon="➕" label={t('addAsset', lang)} onPress={() => go('/asset/new')} testID="add-asset" />
      {simple ? (
        <>
          <Btn kind="secondary" icon="🎤" label="Say it" onPress={() => go('/asset/new')} testID="simple-say" />
          <Btn kind="secondary" icon="📷" label="Snap a document" onPress={() => go('/asset/new')} testID="simple-snap" />
          <AskForHelp />
        </>
      ) : null}
      {cons.assetCount === 0 && svc.me?.role === 'admin' ? <SampleDataCard /> : null}
      {shown.length > 1 ? (
        <Card testID="networth-chart">
          <H>Net worth over time</H>
          <TrendChart points={shown} />
          <T sub>Rebuilt from every value you recorded, month by month. Update values when they change to keep it true.</T>
        </Card>
      ) : null}
      {cons.byCategory.length ? (
        <Card testID="allocation">
          <H>What the family owns</H>
          <AllocationBar rows={svc.allocation()} />
        </Card>
      ) : null}
      {cons.loans.length ? (
        <Card testID="debts-card">
          <H>Loans taken ({cons.loans.length})</H>
          {cons.loans.map((l) => (
            <Pressable key={l.id} onPress={() => go(`/asset/${l.id}`)}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T style={{ flex: 1 }} numberOfLines={1} raw>
                  🧾 {l.title}
                </T>
                <Money value={-l.currentValue} currency={l.currency} color="#B3261E" bold />
              </Row>
            </Pressable>
          ))}
        </Card>
      ) : null}
    </>
  );
  const right = (
    <>
      {stock.length ? (
        <Card testID="stock-summary">
          <H>Stock & unsold units</H>
          {stock.map((r) => (
            <Pressable key={r.categoryId + r.group} onPress={() => go('/search', { categoryId: r.categoryId })}>
              <T bold raw>
                {r.icon} {r.group}: {r.open} {tr('of')} {r.total} {tr(r.unit)} {tr(r.unit === 'items' ? 'in stock' : 'unsold')}
              </T>
              <T sub raw>
                {r.booked ? `${r.booked} ${tr('booked')} · ` : ''}
                {r.sold} {tr('sold')} · {tr('unsold value')} {money(r.openValue)}
              </T>
              <Progress percent={r.total ? ((r.total - r.open) / r.total) * 100 : 0} />
            </Pressable>
          ))}
        </Card>
      ) : null}
      <Card>
        <H>{t('byMember', lang)}</H>
        <Bars rows={cons.byMember.map((b) => ({ label: `${b.member.name} (${b.member.relation})`, value: b.value }))} />
      </Card>
      <Card>
        <H>{t('byCategory', lang)}</H>
        {cons.byCategory.length ? <Bars rows={cons.byCategory.map((b) => ({ label: `${b.category.icon} ${b.category.label}`, value: b.value }))} /> : <T sub>No assets yet. Tap “Add asset”.</T>}
        {cons.zeroValue.length ? (
          showZero ? (
            <T sub testID="zero-value-list" raw>
              {cons.zeroValue.map((b) => `${b.category.icon} ${tr(b.category.label)}`).join(' · ')} · {tr('no value recorded (lockers, cover-only insurance)')}
            </T>
          ) : (
            <Btn small kind="ghost" label={`+ ${cons.zeroValue.length} with no value`} onPress={() => setShowZero(true)} testID="show-zero-value" />
          )
        ) : null}
      </Card>
      {reminders.length ? (
        <Card onPress={() => go('/reminders')}>
          <H>{t('comingUp', lang)}</H>
          {reminders.map((r) => (
            <Row key={r.id} style={{ justifyContent: 'space-between' }}>
              <T style={{ flex: 1 }} numberOfLines={1}>
                {r.label}: {r.title}
              </T>
              <Badge label={r.daysLeft < 0 ? `${-r.daysLeft}d overdue` : `${formatDate(r.date)}`} tone={r.daysLeft <= 30 ? 'warn' : 'neutral'} />
            </Row>
          ))}
        </Card>
      ) : null}
      {simple ? null : <Shortcuts />}
    </>
  );
  if (!wide) return (
    <>
      {left}
      {right}
    </>
  );
  return (
    <View style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-start' }} testID="two-columns">
      <View style={{ flex: 1.1, gap: 14 }}>{left}</View>
      <View style={{ flex: 1, gap: 14 }}>{right}</View>
    </View>
  );
}

/** Setup card for new families, "still to add" reminders and the backup reminder. */
function EasyStart() {
  const { svc } = useVault();
  const go = useGo();
  const isAdmin = svc.me?.role === 'admin';
  const setup = svc.household?.settings.setup;
  const todo = svc.setupTodo();
  const backup = svc.backupStatus();
  return (
    <>
      {isAdmin && !setup?.done && svc.liveAssets().length < 3 ? (
        <Card testID="start-setup" onPress={() => go('/setup')}>
          <T bold>🧭 Set up your family in 3 easy steps</T>
          <T sub>Add family members, tick what you own, then add the first asset by voice, typing or a photo of its document.</T>
          <Btn label="Start setup" onPress={() => go('/setup')} testID="start-setup-btn" />
        </Card>
      ) : null}
      {todo.length ? (
        <Card testID="still-to-add">
          <T bold>📝 Still to add</T>
          <Row wrap>
            {todo.map((id) => {
              const c = svc.category(id)!;
              return <Btn key={id} small kind="secondary" icon={c.icon} label={c.label} onPress={() => go(`/asset/new?categoryId=${id}`)} testID={`todo-${id}`} />;
            })}
          </Row>
        </Card>
      ) : null}
      {isAdmin && backup.due ? (
        <Card testID="backup-due" onPress={() => go('/exports')}>
          <T bold>💾 {backup.daysSince == null ? tr('Time to make your first backup') : trf('Last backup was {n} days ago', { n: String(backup.daysSince) })}</T>
          <T sub>Save an encrypted backup file to Google Drive, OneDrive or a pen drive, so nothing is lost if this phone or laptop is.</T>
          <Btn small label="Back up now" onPress={() => go('/exports')} testID="backup-now" />
        </Card>
      ) : null}
    </>
  );
}

/** Simple mode: opens an email to the other adults asking for help. */
function AskForHelp() {
  const { svc } = useVault();
  const helpers = svc.activeMembers.filter((m) => m.id !== svc.me?.id && m.role !== 'minor' && m.email);
  if (!helpers.length) return null;
  const subject = tr('Please help me with AssetsVault');
  const body = trf('Hi, could you help me add or update our family assets in AssetsVault? – {name}', { name: svc.me?.name ?? '' });
  const href = `mailto:${helpers.map((m) => m.email).join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return (
    <Btn
      kind="secondary"
      icon="🙋"
      label="Ask family for help"
      testID="ask-help"
      onPress={() => {
        if (typeof window !== 'undefined' && (window as any).open) (window as any).open(href, '_self');
        else Linking.openURL(href);
      }}
    />
  );
}

function MoneyInline({ value }: { value: number }) {
  const money = useMoney();
  return <>{money(value)}</>;
}

function MemberTab({ member }: { member: Member }) {
  const { svc } = useVault();
  const go = useGo();
  const c = useTheme();
  const assets = svc.visibleAssets(member.id);
  const ids = svc.identitiesFor(member.id);
  const today = istDateString(svc.now());
  const canAdd = svc.canEditAsset({ owners: [{ memberId: member.id, percent: 100 }] });
  const cats = svc.categories;
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const groups = cats.map((cat) => ({ cat, list: assets.filter((a) => a.categoryId === cat.id) })).filter((g) => g.list.length);
  const allClosed = groups.length > 0 && groups.every((g) => closed[g.cat.id]);
  // Completeness: assets with all key documents (and a nominee, except debts).
  const complete = assets.filter((a) => !svc.missingDocs(a).length && (svc.isLiability(a) || !!a.nominee)).length;
  const series = svc.netWorthSeries(12, [member.id]);
  const first = series.findIndex((p) => p.gross > 0 || p.debts > 0);
  const hasValuables = assets.some((a) => a.categoryId === 'jewelry' || a.categoryId === 'watch' || a.categoryId === 'diamond');
  return (
    <>
      <Card onPress={() => go(`/member/${member.id}`)} testID="member-card">
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T size={FONT.h2} bold>
              {member.name}
            </T>
            <T sub>
              {member.relation} · {member.role === 'admin' ? 'Admin' : member.role === 'minor' ? 'Minor (managed by parents)' : 'Adult'}
              {member.email ? ` · ${member.email}` : ''}
            </T>
            {member.pan ? <T sub>PAN {mask(member.pan)}</T> : null}
          </View>
          <T size={22}>›</T>
        </Row>
        <Money value={svc.netWorth([member.id])} size={FONT.big - 4} bold testID="member-total" />
        <T sub>{assets.length} assets (their share of joint assets)</T>
        {first >= 0 && series.length - first > 1 ? <TrendChart points={series.slice(first)} testID="member-chart" /> : null}
      </Card>
      {assets.length ? (
        <Card testID="member-completeness" onPress={() => go('/checklist', { memberId: member.id })}>
          <T bold raw>
            {tr('Fully documented')}: {complete} {tr('of')} {assets.length}
          </T>
          <Progress percent={(complete / assets.length) * 100} />
          <T sub>Fully documented = all key papers saved and a nominee named. Tap to see what is missing.</T>
        </Card>
      ) : null}
      <Row wrap>
        {(['driving_licence', 'passport'] as const).map((k) => {
          const rec = ids.find((i) => i.kind === k);
          const days = rec?.expiryDate ? daysBetween(today, rec.expiryDate) : null;
          return (
            <View key={k} style={{ flexGrow: 1, flexBasis: 240 }}>
              <Card onPress={() => go(`/member/${member.id}`)}>
                <T bold>{k === 'passport' ? '🛂 Passport' : '🪪 Driving licence'}</T>
                {rec ? (
                  <>
                    <T sub>
                      {mask(rec.number)} · expires {formatDate(rec.expiryDate)}
                    </T>
                    <Row wrap>
                      {days != null && days <= 180 ? <Badge label={days < 0 ? 'Expired' : `${days} days left`} tone={days < 30 ? 'danger' : 'warn'} /> : null}
                      {svc.missingIdentityDocs(rec).length ? <Badge label="Copies missing" tone="warn" /> : <Badge label="Copies saved" tone="ok" />}
                    </Row>
                  </>
                ) : (
                  <T sub>Not added yet – tap to add {kindLabel(k).toLowerCase()} details</T>
                )}
              </Card>
            </View>
          );
        })}
      </Row>
      {canAdd ? <Btn icon="➕" label={`Add asset for ${member.name}`} onPress={() => go('/asset/new', { memberId: member.id })} testID="add-asset-member" /> : null}
      <Row wrap>
        {groups.length > 1 ? (
          <Btn small kind="ghost" label={allClosed ? 'Expand all' : 'Collapse all'} testID="collapse-all" onPress={() => setClosed(allClosed ? {} : Object.fromEntries(groups.map((g) => [g.cat.id, true])))} />
        ) : null}
        {hasValuables ? <Btn small kind="ghost" icon="🖼️" label="Photo gallery" onPress={() => go('/gallery', { memberId: member.id })} testID="member-gallery" /> : null}
      </Row>
      {groups.map(({ cat, list }) => (
          <View key={cat.id} style={{ gap: 8 }}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: !closed[cat.id] }} testID={`group-${cat.id}`} onPress={() => setClosed((x) => ({ ...x, [cat.id]: !x[cat.id] }))}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T bold size={FONT.body + 1}>
                  {cat.icon} {cat.label} ({list.length})
                </T>
                <T sub raw>
                  {closed[cat.id] ? '▸' : '▾'} <MoneyInline value={list.reduce((t, a) => t + (svc.valueInBase(a) * (a.owners.find((o) => o.memberId === member.id)?.percent ?? 0)) / 100, 0)} />
                </T>
              </Row>
            </Pressable>
            {closed[cat.id] ? null : list.map((a) => {
              const missing = svc.missingDocs(a);
              const share = a.owners.find((o) => o.memberId === member.id)?.percent ?? 0;
              return (
                <Card key={a.id} onPress={() => go(`/asset/${a.id}`)} testID={`asset-${a.title}`}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <T bold style={{ flex: 1 }} numberOfLines={2}>
                      {a.title}
                    </T>
                    <Money value={svc.isLiability(a) ? -a.currentValue : a.currentValue} currency={a.currency} bold color={svc.isLiability(a) ? '#B3261E' : undefined} />
                  </Row>
                  <Row wrap>
                    {a.owners.length > 1 ? <Badge label={`Joint · ${share}%`} /> : null}
                    <Badge label={`📎 ${plural(svc.documentsFor('asset', a.id).length, 'doc')}`} tone={svc.documentsFor('asset', a.id).length ? 'ok' : 'neutral'} />
                    {missing.length ? <Badge label={`Missing: ${missing.join(', ')}`} tone="warn" /> : null}
                  </Row>
                </Card>
              );
            })}
          </View>
        ))}
      {!assets.length ? (
        <Card>
          <T sub>No assets for {member.name} yet.</T>
        </Card>
      ) : null}
      <Btn kind="ghost" icon="🕘" label={`${member.name}'s activity`} onPress={() => go('/activity', { memberId: member.id })} />
      <View style={{ height: 1, backgroundColor: c.border }} />
    </>
  );
}

/** Empty vault: offer to fill it with the sample family (spouse, 5 children, assets in every category, documents). */
function SampleDataCard() {
  const { svc, showToast } = useVault();
  return (
    <Card testID="sample-data-card">
      <H>Want to explore first?</H>
      <T sub>Load sample data: a spouse and 5 children, assets across the main categories and sample documents. You can delete it all later from each member's tab.</T>
      <Btn
        kind="secondary"
        icon="🧪"
        label="Load sample data"
        testID="load-sample-data"
        onPress={async () => {
          if (!(await confirmAsync('Load sample data?', 'Adds sample family members, assets and documents to your vault. Change emails go to example addresses only.', 'Load'))) return;
          await seedDemo(svc);
          showToast('Sample data loaded');
        }}
      />
    </Card>
  );
}

// Stocks tab: every share the signed-in person may see (from the "Shares held" lines on Stock / Demat accounts),
// with today's price and the change from yesterday's close. Prices come from the app's /api/quotes (Yahoo Finance,
// may be delayed); the last good prices are kept on this device and shown with their time when the feed is down.
function StocksTab() {
  const { svc } = useVault();
  const c = useTheme();
  const go = useGo();
  const hide = svc.hideValues;
  const rows = collectHoldings(svc.visibleAssets());
  const symbols = rows.map((r) => r.ticker);
  const key = symbols.join(',');
  const [res, setRes] = useState<QuoteResult | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async (force = false) => {
    if (!symbols.length) return;
    setBusy(true);
    try {
      setRes(await getQuotes(symbols, { force }));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    setRes(null);
    load();
  }, [key]);

  if (!rows.length) {
    const canAdd = svc.canEditAsset({ owners: [{ memberId: svc.me!.id, percent: 100 }] });
    return (
      <Card testID="stocks-empty">
        <H>📈 Stocks</H>
        <T>No shares listed yet.</T>
        <T sub>Open a Stock / Demat account and type the shares in "Shares held", one per line: ticker, quantity (for example RELIANCE.NS, 50 or AAPL, 10). They will show here with today's price.</T>
        {canAdd ? <Btn icon="➕" label="Add Stock / Demat account" onPress={() => go('/asset/new', { categoryId: 'demat' })} testID="stocks-add" /> : null}
      </Card>
    );
  }

  const base = svc.household?.settings.baseCurrency ?? 'INR';
  const fx = svc.household?.settings.fxRates ?? {};
  const toBase = (v: number, cur?: string) => (!cur || cur === base ? v : fx[cur] ? v * fx[cur] : null);
  let total = 0;
  let totalChange = 0;
  let counted = 0;
  for (const r of rows) {
    const q = res?.quotes[r.ticker];
    const ch = dayChange(q);
    if (!q || !r.quantity) continue;
    const v = toBase(q.price * r.quantity, q.currency);
    if (v == null) continue;
    total += v;
    totalChange += ch ? toBase(ch.amount * r.quantity, q.currency) ?? 0 : 0;
    counted++;
  }
  const times = Object.values(res?.fetchedAt ?? {}).sort();
  const latest = times[times.length - 1];
  const up = (n: number) => (n > 0 ? c.ok : n < 0 ? c.danger : c.sub);
  const arrow = (n: number) => (n > 0 ? '▲' : n < 0 ? '▼' : '•');
  const sign = (n: number) => (n > 0 ? '+' : '');

  return (
    <>
      <Card testID="stocks-summary">
        <Row style={{ justifyContent: 'space-between' }}>
          <H>📈 Stocks</H>
          <Btn small kind="secondary" icon="🔄" label="Refresh prices" busy={busy} onPress={() => load(true)} testID="stocks-refresh" />
        </Row>
        <T sub>{plural(rows.length, 'stock')} across the accounts you can see</T>
        {counted ? (
          <>
            <T size={FONT.big - 6} bold raw testID="stocks-total">
              {hide ? '•••••' : formatMoney(total, base)}
            </T>
            <T raw bold color={up(totalChange)} testID="stocks-total-change">
              {hide ? '•••••' : `${arrow(totalChange)} ${sign(totalChange)}${formatMoney(totalChange, base)} ${tr("today")}`}
            </T>
          </>
        ) : null}
        {res?.offline || res?.stale ? (
          <T sub color={c.warn} testID="stocks-stale">
            Live prices could not be reached just now. Showing the last prices saved on this device, where there are any.
          </T>
        ) : null}
        <T sub>Prices from Yahoo Finance and may be delayed. Only the ticker symbols are sent to get them.</T>
        {latest ? (
          <T sub raw testID="stocks-updated">
            {trf('Updated {time}', { time: new Date(latest).toLocaleString() })}
          </T>
        ) : null}
      </Card>
      {rows.map((r) => {
        const q = res?.quotes[r.ticker];
        const ch = dayChange(q);
        const owners = r.memberIds.map((id) => svc.memberName(id)).join(', ');
        return (
          <Card key={r.ticker} testID={`stock-${r.ticker}`}>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1, gap: 2 }}>
                <T bold raw size={FONT.h2 - 2}>
                  {r.ticker}
                </T>
                {q?.name ? (
                  <T sub raw numberOfLines={1}>
                    {q.name}
                  </T>
                ) : null}
                <T sub raw>
                  {hide ? '' : `${r.quantity} ${tr('shares')} · `}
                  {r.accounts.join(', ')}
                  {owners ? ` · ${owners}` : ''}
                </T>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 2 }}>
                {q ? (
                  <>
                    <T bold raw testID={`stock-price-${r.ticker}`}>
                      {formatPrice(q.price, q.currency)}
                    </T>
                    {ch ? (
                      <T bold raw color={up(ch.amount)} testID={`stock-change-${r.ticker}`}>
                        {`${arrow(ch.amount)} ${sign(ch.amount)}${formatPrice(ch.amount, q.currency)} (${sign(ch.percent)}${ch.percent.toFixed(2)}%)`}
                      </T>
                    ) : (
                      <T sub>No change from yesterday available</T>
                    )}
                    {!hide && r.quantity ? (
                      <T sub raw>
                        {formatPrice(q.price * r.quantity, q.currency)}
                      </T>
                    ) : null}
                  </>
                ) : (
                  <T sub color={c.warn} testID={`stock-unavailable-${r.ticker}`}>
                    {res || !busy ? 'Price unavailable' : 'Getting price…'}
                  </T>
                )}
              </View>
            </Row>
          </Card>
        );
      })}
    </>
  );
}
