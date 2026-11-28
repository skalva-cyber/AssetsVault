import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import { AssetForm } from '../../components/AssetForm';
import { Empty, Screen } from '../../components/ui';
import { useVault } from '../../lib/VaultContext';

export default function EditAsset() {
  const { svc } = useVault();
  const { id } = useLocalSearchParams<{ id: string }>();
  const a = svc.asset(id);
  const cat = a && svc.category(a.categoryId);
  return <Screen title="Edit asset">{a && cat ? <AssetForm category={cat} initial={a} /> : <Empty text="Asset not found" />}</Screen>;
}
