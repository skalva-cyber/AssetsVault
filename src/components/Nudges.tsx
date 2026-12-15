// Home screen nudges (plan sections 12d and 12e): quick action pills, the monthly refresh offer, the Family
// Readiness ring, "Last updated by", and the gold / silver rate-change banner.
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { familyReadiness, lastUpdated, quickActions, shouldOfferRefresh, staleItems } from '../core/engagement';
import { applyRevalue, dismissSpike, fetchLiveRates, LiveRates, metalSpikes, revaluePreview, weightItems } from '../core/rates';
import { formatMoney } from '../core/util';
import { FONT, useTheme } from '../lib/theme';
import { useVault } from '../lib/VaultContext';
import { Btn, Card, H, Progress, Row, T, useGo } from './ui';

export function QuickActions() {
  const { svc } = useVault();
  const c = useTheme();
  const go = useGo();
  if (svc.me?.viewOnly) return null;
  const actions = quickActions(svc);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} testID="quick-actions" contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
      {actions.map((a) => (
        <Pressable key={a.id} testID={`qa-${a.id}`} accessibilityRole="button" accessibilityLabel={a.hint ? `${a.label}. ${a.hint}` : a.label} onPress={() => go(a.path, a.params)} style={{ borderRadius: 20, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, paddingHorizontal: 14, paddingVertical: 8 }}>
          <Text style={{ color: c.text, fontSize: FONT.small, fontWeight: '600' }}>
            {a.icon} {a.label}
          </Text>
          {a.hint ? <Text style={{ color: c.sub, fontSize: FONT.small - 2 }}>{a.hint}</Text> : null}
        </Pressable>
      ))}
    </ScrollView>
  );
}

export function RefreshOffer() {
  const { svc } = useVault();
  const go = useGo();
  if (!shouldOfferRefresh(svc)) return null;
  const n = staleItems(svc).length;
  return (
    <Card testID="refresh-offer">
      <T bold>🔄 {n} balances haven't been updated in over a month</T>
      <T sub>Bank, cash and loan balances drift. Go through them one card at a time; it takes about a minute.</T>
      <Btn small icon="⏱️" label="Refresh balances" testID="refresh-start" onPress={() => go('/refresh')} />
    </Card>
  );
}

/** A ring split into four quarters, one per check: green when that check is complete. */
export function ReadinessRing() {
  const { svc } = useVault();
  const c = useTheme();
  const go = useGo();
  const r = familyReadiness(svc);
  const col = (i: number) => (r.segments[i].percent >= 100 ? c.ok : r.segments[i].percent > 0 ? c.warn : c.chip);
  return (
    <Card testID="readiness">
      <H>Family readiness</H>
      <Row style={{ alignItems: 'center', gap: 16 }}>
        <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: r.percent }} style={{ width: 88, height: 88, borderRadius: 44, borderWidth: 10, borderTopColor: col(0), borderRightColor: col(1), borderBottomColor: col(2), borderLeftColor: col(3), transform: [{ rotate: '45deg' }], alignItems: 'center', justifyContent: 'center' }}>
          <Text testID="readiness-percent" style={{ transform: [{ rotate: '-45deg' }], color: c.text, fontSize: FONT.body + 2, fontWeight: '700' }}>{r.percent}%</Text>
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          {r.segments.map((s) => (
            <Pressable key={s.id} testID={`readiness-${s.id}`} accessibilityRole="button" onPress={() => go(s.path, s.params)}>
              <T sub raw>{s.percent >= 100 ? '✅' : '•'} {s.label}: {s.percent}%{s.missing && s.percent < 100 ? ' ›' : ''}</T>
              <Progress percent={s.percent} />
            </Pressable>
          ))}
        </View>
      </Row>
    </Card>
  );
}

export function LastUpdatedLine() {
  const { svc } = useVault();
  const l = lastUpdated(svc);
  return l ? <T sub testID="last-updated" raw>{l.text}</T> : null;
}

/** Gold / silver moved more than 2% since the rates the family saved: offer to revalue weight-based jewellery. */
export function MetalSpikeBanner() {
  const { svc, showToast } = useVault();
  const [live, setLive] = useState<LiveRates['metals'] | null>(null);
  const [preview, setPreview] = useState(false);
  const [, setTick] = useState(0);
  const isAdmin = svc.me?.role === 'admin';
  const hasWeight = weightItems(svc, 'Gold').length + weightItems(svc, 'Silver').length > 0;
  useEffect(() => {
    if (!isAdmin || !hasWeight) return;
    fetchLiveRates(svc.household!.settings.baseCurrency, [])
      .then((r) => setLive(r.metals))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, hasWeight]);
  if (!live || !isAdmin) return null;
  const spikes = metalSpikes(svc, live);
  if (!spikes.length) return null;
  const s = spikes[0];
  const rows = preview ? revaluePreview(svc, live) : [];
  return (
    <Card testID="metal-spike">
      <T bold raw>{s.changePct > 0 ? '📈' : '📉'} {s.message}</T>
      {preview ? (
        <>
          {rows.map((x) => (
            <T key={x.asset.id} sub raw>
              {x.asset.title}: {formatMoney(x.from)} → {formatMoney(x.to)}
            </T>
          ))}
          <Row wrap>
            <Btn small icon="✅" label="Update values" testID="spike-apply" onPress={async () => { try { const n = await applyRevalue(svc, live); showToast(`${n} item${n === 1 ? '' : 's'} revalued. The family will be emailed.`); setLive(null); } catch (e: any) { showToast(e?.message ?? String(e)); } }} />
            <Btn small kind="ghost" label="Cancel" onPress={() => setPreview(false)} />
          </Row>
        </>
      ) : (
        <Row wrap>
          <Btn small icon="👀" label="Preview new values" testID="spike-preview" onPress={() => setPreview(true)} />
          <Btn small kind="ghost" label="Not now" testID="spike-dismiss" onPress={async () => { await dismissSpike(svc, s.id); setTick((n) => n + 1); }} />
        </Row>
      )}
    </Card>
  );
}
