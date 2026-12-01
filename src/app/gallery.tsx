// Photo gallery for jewellery, watches and diamonds: pieces are recognised by sight, not by title.
import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Image, Pressable, useWindowDimensions, View } from 'react-native';
import { Chips, Empty, Screen, T, useGo, useMoney } from '../components/ui';
import { toBase64 } from '../core/util';
import { useTheme } from '../lib/theme';
import { useVault } from '../lib/VaultContext';

const GALLERY_CATS = ['jewelry', 'watch', 'diamond', 'antique', 'tpl_jewellery_stock'];

export default function Gallery() {
  const { svc } = useVault();
  const go = useGo();
  const c = useTheme();
  const money = useMoney();
  const { width } = useWindowDimensions();
  const p = useLocalSearchParams<{ memberId?: string }>();
  const [member, setMember] = useState(p.memberId ?? 'all');
  const [cat, setCat] = useState('all');
  const assets = svc.visibleAssets(member === 'all' ? undefined : member).filter((a) => GALLERY_CATS.includes(a.categoryId) && (cat === 'all' || a.categoryId === cat));
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    (async () => {
      for (const a of assets) {
        if (thumbs[a.id] !== undefined) continue;
        const photo = svc.documentsFor('asset', a.id).find((d) => d.mimeType.startsWith('image/') && d.mimeType !== 'image/heic' && d.size < 6_000_000);
        let uri = '';
        if (photo) {
          try {
            const { bytes } = await svc.openDocument(photo.id);
            uri = `data:${photo.mimeType};base64,${toBase64(bytes)}`;
          } catch {
            uri = '';
          }
        }
        if (!live) return;
        setThumbs((x) => ({ ...x, [a.id]: uri }));
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assets.map((a) => a.id).join()]);
  const cols = Math.max(2, Math.min(5, Math.floor((Math.min(width, 900) - 32) / 170)));
  return (
    <Screen title="Jewellery & watch gallery" testID="gallery">
      <Chips options={[{ id: 'all', label: 'Everyone' }, ...svc.visibleMembers().map((m) => ({ id: m.id, label: m.name }))]} value={member} onChange={setMember} />
      <Chips options={[{ id: 'all', label: 'All' }, ...GALLERY_CATS.map((id) => svc.category(id)).filter(Boolean).map((x) => ({ id: x!.id, label: `${x!.icon} ${x!.label}` }))]} value={cat} onChange={setCat} />
      {!assets.length ? <Empty text="No jewellery, watches or diamonds here yet." /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 }}>
        {assets.map((a) => (
          <View key={a.id} style={{ width: `${100 / cols}%`, padding: 5 }}>
            <Pressable onPress={() => go(`/asset/${a.id}`)} testID={`gallery-${a.title}`} accessibilityRole="button" accessibilityLabel={a.title} style={{ borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, overflow: 'hidden' }}>
              {thumbs[a.id] ? (
                <Image source={{ uri: thumbs[a.id] }} style={{ width: '100%', aspectRatio: 1 }} resizeMode="cover" />
              ) : (
                <View style={{ width: '100%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tag }}>
                  <T size={40}>{svc.category(a.categoryId)?.icon}</T>
                  {thumbs[a.id] === '' ? <T sub>No photo yet</T> : null}
                </View>
              )}
              <View style={{ padding: 8, gap: 2 }}>
                <T bold numberOfLines={2} raw>
                  {a.title}
                </T>
                <T sub raw>
                  {money(a.currentValue, a.currency)}
                  {a.fields.weight ? ` · ${a.fields.weight} g` : ''}
                </T>
              </View>
            </Pressable>
          </View>
        ))}
      </View>
    </Screen>
  );
}
