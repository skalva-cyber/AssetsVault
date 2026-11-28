// Home: one tab per family member plus the consolidated "Family" tab. Swipe or tap to switch.
import { Stack } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, ScrollView, Text, View } from 'react-native';
import { Badge, Bars, Btn, Card, H, HomeBar, Money, onGoHome, Row, T, useGo } from '../components/ui';
import { seedDemo } from '../core/seed';
import { kindLabel } from '../core/service';
import { confirmAsync } from '../lib/platform';
import { Member } from '../core/types';
import { daysBetween, formatDate, formatMoney, istDateString, mask } from '../core/util';
import { t } from '../lib/i18n';
import { FONT, useTheme } from '../lib/theme';
import { useVault } from '../lib/VaultContext';

export default function Home() {
  const { svc, touch, rt } = useVault();
  const c = useTheme();
  const go = useGo();
  const lang = svc.household?.settings.language ?? 'en';
  const members = svc.visibleMembers();
  const isAdmin = svc.me?.role === 'admin';
  const tabs = useMemo(() => [{ id: 'family', label: `👪 ${t('family', lang)}` }, ...members.map((m) => ({ id: m.id, label: m.name }))], [members.map((m) => m.id + m.name).join(), lang]);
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

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }} onTouchStart={touch}>
      <Stack.Screen
        options={{
          title: svc.household?.name ?? 'AssetsVault',
          headerRight: () => (
            <Row style={{ gap: 4, marginRight: 8 }}>
              <HeaderIcon label="🔍" onPress={() => go('/search')} testID="nav-search" />
              {rt?.mode === 'local' ? <HeaderIcon label="📬" onPress={() => go('/mailbox')} testID="nav-mailbox" /> : null}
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
                <Text style={{ fontSize: FONT.body, fontWeight: '700', color: active ? c.primaryText : c.text }}>{x.label}</Text>
              </Pressable>
            );
          })}
          {isAdmin ? (
            <Pressable testID="add-member-tab" onPress={() => go('/member/edit')} style={{ paddingHorizontal: 18, minHeight: 46, justifyContent: 'center', borderRadius: 23, borderWidth: 1, borderColor: c.border }}>
              <Text style={{ fontSize: FONT.body, fontWeight: '700', color: c.primary }}>+ Member</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>
      <ScrollView {...pan.panHandlers} keyboardShouldPersistTaps="handled">
        <View style={{ padding: 16, gap: 14, paddingBottom: 60, maxWidth: 900, width: '100%', alignSelf: 'center' }}>
          {member ? <MemberTab member={member} /> : <FamilyTab />}
        </View>
      </ScrollView>
    </View>
  );
}

function HeaderIcon({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} testID={testID} accessibilityRole="button" style={{ padding: 8, minWidth: 44, alignItems: 'center' }}>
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

function FamilyTab() {
  const { svc } = useVault();
  const go = useGo();
  const lang = svc.household?.settings.language ?? 'en';
  const cons = svc.consolidated();
  const reminders = svc.reminders(60).slice(0, 4);
  const approvals = svc.pendingApprovals();
  const failed = svc.me?.role === 'admin' ? svc.failedEmails() : [];
  return (
    <>
      <Card testID="family-networth">
        <T sub bold>
          {t('netWorth', lang)} – {t('family', lang)} ({t('consolidated', lang)})
        </T>
        <Money value={cons.total} size={FONT.big} bold testID="family-total" />
        <T sub>
          {cons.assetCount} assets · joint assets counted once, split by ownership % · insurance cover {formatMoney(cons.insuranceCover)} (not counted)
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
      <Btn icon="➕" label={t('addAsset', lang)} onPress={() => go('/asset/new')} testID="add-asset" />
      {cons.assetCount === 0 && svc.me?.role === 'admin' ? <SampleDataCard /> : null}
      <Card>
        <H>{t('byMember', lang)}</H>
        <Bars rows={cons.byMember.map((b) => ({ label: `${b.member.name} (${b.member.relation})`, value: b.value }))} />
      </Card>
      <Card>
        <H>{t('byCategory', lang)}</H>
        {cons.byCategory.length ? <Bars rows={cons.byCategory.map((b) => ({ label: `${b.category.icon} ${b.category.label}`, value: b.value }))} /> : <T sub>No assets yet. Tap “Add asset”.</T>}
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
      <Shortcuts />
    </>
  );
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
      </Card>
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
      {cats
        .map((cat) => ({ cat, list: assets.filter((a) => a.categoryId === cat.id) }))
        .filter((g) => g.list.length)
        .map(({ cat, list }) => (
          <View key={cat.id} style={{ gap: 8 }}>
            <T bold size={FONT.body + 1}>
              {cat.icon} {cat.label} ({list.length})
            </T>
            {list.map((a) => {
              const missing = svc.missingDocs(a);
              const share = a.owners.find((o) => o.memberId === member.id)?.percent ?? 0;
              return (
                <Card key={a.id} onPress={() => go(`/asset/${a.id}`)} testID={`asset-${a.title}`}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <T bold style={{ flex: 1 }} numberOfLines={2}>
                      {a.title}
                    </T>
                    <Money value={a.currentValue} currency={a.currency} bold />
                  </Row>
                  <Row wrap>
                    {a.owners.length > 1 ? <Badge label={`Joint · ${share}%`} /> : null}
                    <Badge label={`📎 ${svc.documentsFor('asset', a.id).length} docs`} tone="ok" />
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
