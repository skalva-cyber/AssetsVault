import { Platform, useColorScheme } from 'react-native';
import { useVault } from './VaultContext';

export interface Palette {
  bg: string; card: string; text: string; sub: string; border: string; primary: string; primaryText: string;
  danger: string; warn: string; ok: string; chip: string; chipActive: string; bar: string[];
  /** Gold accent and the warm chip used for category tags (from the home page design). */
  accent: string; tag: string; tagText: string; heroBg: string;
}

const light: Palette = {
  bg: '#F8F3EB', card: '#FFFDF8', text: '#13261C', sub: '#5A6359', border: '#E7DDCD', primary: '#164A32', primaryText: '#FFFFFF',
  danger: '#B3261E', warn: '#9A6700', ok: '#1E7B34', chip: '#EFE6D6', chipActive: '#164A32',
  bar: ['#164A32', '#C08A2E', '#3B82C4', '#8E5BB5', '#2A9D8F', '#C24B6B', '#6A7F2B', '#5C6BC0'],
  accent: '#B27A1F', tag: '#F1E6D2', tagText: '#3A3226', heroBg: '#F5E9D3',
};
const dark: Palette = {
  bg: '#0F1511', card: '#18201B', text: '#EEF2EC', sub: '#AEB8AE', border: '#2E3A31', primary: '#5FBF8E', primaryText: '#08140D',
  danger: '#F2B8B5', warn: '#E8C26A', ok: '#7FD18F', chip: '#25302A', chipActive: '#5FBF8E',
  bar: ['#5FBF8E', '#E2B45F', '#7AB8F0', '#C39BE6', '#5CD1C1', '#F08BA6', '#B5CF6A', '#9FA8F0'],
  accent: '#E2B45F', tag: '#2C2A22', tagText: '#EADFC8', heroBg: '#1C241E',
};

export function useTheme(): Palette {
  const sys = useColorScheme();
  const { svc } = useVault();
  const pref = svc.household?.settings.theme ?? 'system';
  applySimpleMode(!!svc.household?.settings.simple);
  const mode = pref === 'system' ? sys ?? 'light' : pref;
  return mode === 'dark' ? dark : light;
}

export const FONT = { body: 17, small: 14, title: 24, h2: 20, big: 30 };
const NORMAL = { ...FONT };
const LARGE = { body: 21, small: 17, title: 28, h2: 24, big: 36 };
/** Simple mode: larger text and taller buttons everywhere (read at render time). */
export const SIMPLE = { on: false };
export function applySimpleMode(on: boolean) {
  if (SIMPLE.on === on) return;
  SIMPLE.on = on;
  Object.assign(FONT, on ? LARGE : NORMAL);
}

/** Display serif for headings (matches the home page design; uses fonts every device already has). */
export const SERIF = Platform.select({ web: 'Georgia, "Iowan Old Style", "Times New Roman", serif', ios: 'Georgia', android: 'serif', default: 'serif' });
