// Links to the public privacy policy and terms of use (public/privacy.html, public/terms.html).
import React from 'react';
import { Linking, View } from 'react-native';
import { apiBase } from '../lib/ai';
import { FONT, useTheme } from '../lib/theme';
import { TrText } from './ui';

export const legalUrl = (page: 'privacy' | 'terms') => `${apiBase()}/${page}.html`;

export function LegalLinks({ center }: { center?: boolean }) {
  const c = useTheme();
  const link = { color: c.primary, fontSize: FONT.small, textDecorationLine: 'underline' as const };
  return (
    <View testID="legal-links" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, justifyContent: center ? 'center' : 'flex-start' }}>
      <TrText testID="link-privacy" accessibilityRole="link" onPress={() => void Linking.openURL(legalUrl('privacy'))} style={link}>Privacy policy</TrText>
      <TrText testID="link-terms" accessibilityRole="link" onPress={() => void Linking.openURL(legalUrl('terms'))} style={link}>Terms of use</TrText>
    </View>
  );
}
