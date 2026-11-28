import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { AssetForm, CategoryGrid } from '../../components/AssetForm';
import { Btn, Screen, T, useGo } from '../../components/ui';
import { CategoryDef } from '../../core/types';
import { useVault } from '../../lib/VaultContext';

export default function NewAsset() {
  const { svc } = useVault();
  const go = useGo();
  const p = useLocalSearchParams<{ categoryId?: string; memberId?: string }>();
  const [cat, setCat] = useState<CategoryDef | undefined>(p.categoryId ? svc.category(p.categoryId) : undefined);
  return (
    <Screen title={cat ? `Add ${cat.label}` : 'Choose a category'}>
      {cat ? (
        <AssetForm category={cat} defaultOwner={p.memberId} />
      ) : (
        <>
          <T sub>What would you like to record?</T>
          <CategoryGrid categories={svc.categories} onPick={setCat} />
          {svc.me?.role === 'admin' ? <Btn kind="ghost" icon="🧩" label="Create a custom category" onPress={() => go('/categories')} /> : null}
        </>
      )}
    </Screen>
  );
}
