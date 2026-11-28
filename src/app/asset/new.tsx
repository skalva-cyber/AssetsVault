import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { AssetForm, CategoryGrid } from '../../components/AssetForm';
import { QuickAdd } from '../../components/QuickAdd';
import { Btn, Card, Screen, T, useGo } from '../../components/ui';
import { SmartFill } from '../../core/smartfill';
import { CategoryDef } from '../../core/types';
import { trf } from '../../lib/i18n';
import { PickedFile } from '../../lib/platform';
import { useVault } from '../../lib/VaultContext';

export default function NewAsset() {
  const { svc } = useVault();
  const go = useGo();
  const p = useLocalSearchParams<{ categoryId?: string; memberId?: string }>();
  const [cat, setCat] = useState<CategoryDef | undefined>(p.categoryId ? svc.category(p.categoryId) : undefined);
  const [fill, setFill] = useState<{ f: SmartFill; file?: PickedFile } | undefined>();
  return (
    <Screen title={cat ? trf('Add {category}', { category: cat.label }) : 'Choose a category'}>
      {cat ? (
        <AssetForm key={cat.id + (fill ? 'f' : '')} category={cat} defaultOwner={p.memberId} prefill={fill?.f} sourceFile={fill?.file} />
      ) : (
        <>
          <QuickAdd
            onFill={(f, file) => {
              setFill({ f, file });
              const c = f.categoryId ? svc.category(f.categoryId) : undefined;
              if (c) setCat(c);
            }}
          />
          {fill && !cat ? (
            <Card testID="pick-for-fill">
              <T bold>Which kind of asset is it? Pick one below and we will fill in what we understood.</T>
            </Card>
          ) : null}
          <T sub>Or pick what you would like to record:</T>
          <CategoryGrid categories={svc.categories} onPick={setCat} />
          {svc.me?.role === 'admin' ? <Btn kind="ghost" icon="🧩" label="Create a custom category" onPress={() => go('/categories')} /> : null}
        </>
      )}
    </Screen>
  );
}
