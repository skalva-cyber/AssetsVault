// English by default; key labels translated for regional-language users.
type Lang = 'en' | 'hi' | 'te' | 'ta' | 'kn';
const T: Record<string, Partial<Record<Lang, string>>> = {
  family: { hi: 'परिवार', te: 'కుటుంబం', ta: 'குடும்பம்', kn: 'ಕುಟುಂಬ' },
  netWorth: { hi: 'कुल संपत्ति', te: 'మొత్తం ఆస్తి', ta: 'மொத்த சொத்து', kn: 'ಒಟ್ಟು ಆಸ್ತಿ' },
  addAsset: { hi: 'संपत्ति जोड़ें', te: 'ఆస్తి జోడించు', ta: 'சொத்து சேர்', kn: 'ಆಸ್ತಿ ಸೇರಿಸಿ' },
  documents: { hi: 'दस्तावेज़', te: 'పత్రాలు', ta: 'ஆவணங்கள்', kn: 'ದಾಖಲೆಗಳು' },
  reminders: { hi: 'अनुस्मारक', te: 'రిమైండర్లు', ta: 'நினைவூட்டல்கள்', kn: 'ಜ್ಞಾಪನೆಗಳು' },
  search: { hi: 'खोजें', te: 'వెతుకు', ta: 'தேடு', kn: 'ಹುಡುಕಿ' },
  settings: { hi: 'सेटिंग्स', te: 'సెట్టింగ్‌లు', ta: 'அமைப்புகள்', kn: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು' },
};
const EN: Record<string, string> = {
  family: 'Family', netWorth: 'Net worth', addAsset: 'Add asset', documents: 'Documents', reminders: 'Reminders', search: 'Search', settings: 'Settings',
};
export function t(key: keyof typeof EN, lang: Lang = 'en') {
  return T[key]?.[lang] ?? EN[key];
}
export const LANGUAGES: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' }, { id: 'hi', label: 'हिन्दी' }, { id: 'te', label: 'తెలుగు' }, { id: 'ta', label: 'தமிழ்' }, { id: 'kn', label: 'ಕನ್ನಡ' },
];
