// The app's main screens in 10 languages. English is the default; any missing text falls back to English.
export type Lang = 'en' | 'hi' | 'te' | 'ta' | 'kn' | 'es' | 'fr' | 'de' | 'pt' | 'zh';

const KEYS = [
  'family', 'netWorth', 'consolidated', 'addAsset', 'documents', 'docChecklist', 'reminders', 'exportImport', 'quarterly', 'statementAgent',
  'recentlyDeleted', 'activityLog', 'search', 'settings', 'goMain', 'logOut', 'signedInAs', 'byMember', 'byCategory', 'comingUp',
  'assets', 'display', 'language', 'theme', 'checkEmails', 'currency',
] as const;
export type TKey = (typeof KEYS)[number];

// One row per language, in the order of KEYS.
const ROWS: Record<Lang, string[]> = {
  en: ['Family', 'Net worth', 'consolidated', 'Add asset', 'Documents', 'Documents checklist', 'Reminders', 'Export / Import', 'Quarterly reports', 'Statement agent',
    'Recently deleted', 'Activity log', 'Search', 'Settings', 'Go back to main page', 'Log out', 'Signed in as', 'By member', 'By category', 'Coming up',
    'assets', 'Display', 'Language', 'Theme', 'Check emails now', 'Family currency'],
  hi: ['परिवार', 'कुल संपत्ति', 'समेकित', 'संपत्ति जोड़ें', 'दस्तावेज़', 'दस्तावेज़ जाँच सूची', 'अनुस्मारक', 'निर्यात / आयात', 'तिमाही रिपोर्ट', 'स्टेटमेंट एजेंट',
    'हाल ही में हटाए गए', 'गतिविधि लॉग', 'खोजें', 'सेटिंग्स', 'मुख्य पेज पर वापस जाएँ', 'लॉग आउट', 'साइन इन:', 'सदस्य अनुसार', 'श्रेणी अनुसार', 'आने वाले',
    'संपत्तियाँ', 'डिस्प्ले', 'भाषा', 'थीम', 'ईमेल अभी जाँचें', 'परिवार की मुद्रा'],
  te: ['కుటుంబం', 'మొత్తం ఆస్తి', 'ఏకీకృత', 'ఆస్తి జోడించు', 'పత్రాలు', 'పత్రాల చెక్‌లిస్ట్', 'రిమైండర్లు', 'ఎగుమతి / దిగుమతి', 'త్రైమాసిక నివేదికలు', 'స్టేట్‌మెంట్ ఏజెంట్',
    'ఇటీవల తొలగించినవి', 'కార్యకలాపాల లాగ్', 'వెతుకు', 'సెట్టింగ్‌లు', 'ముఖ్య పేజీకి తిరిగి వెళ్ళు', 'లాగ్ అవుట్', 'సైన్ ఇన్:', 'సభ్యుల వారీగా', 'వర్గాల వారీగా', 'రాబోయేవి',
    'ఆస్తులు', 'ప్రదర్శన', 'భాష', 'థీమ్', 'ఇమెయిల్‌లు ఇప్పుడు తనిఖీ చేయి', 'కుటుంబ కరెన్సీ'],
  ta: ['குடும்பம்', 'மொத்த சொத்து', 'ஒருங்கிணைந்த', 'சொத்து சேர்', 'ஆவணங்கள்', 'ஆவண சரிபார்ப்பு பட்டியல்', 'நினைவூட்டல்கள்', 'ஏற்றுமதி / இறக்குமதி', 'காலாண்டு அறிக்கைகள்', 'ஸ்டேட்மென்ட் ஏஜென்ட்',
    'சமீபத்தில் நீக்கப்பட்டவை', 'செயல்பாட்டுப் பதிவு', 'தேடு', 'அமைப்புகள்', 'முதன்மைப் பக்கத்திற்குத் திரும்பு', 'வெளியேறு', 'உள்நுழைந்தவர்:', 'உறுப்பினர் வாரியாக', 'வகை வாரியாக', 'வரவிருப்பவை',
    'சொத்துகள்', 'காட்சி', 'மொழி', 'தீம்', 'மின்னஞ்சல்களை இப்போது சரிபார்', 'குடும்ப நாணயம்'],
  kn: ['ಕುಟುಂಬ', 'ಒಟ್ಟು ಆಸ್ತಿ', 'ಏಕೀಕೃತ', 'ಆಸ್ತಿ ಸೇರಿಸಿ', 'ದಾಖಲೆಗಳು', 'ದಾಖಲೆಗಳ ಪರಿಶೀಲನಾ ಪಟ್ಟಿ', 'ಜ್ಞಾಪನೆಗಳು', 'ರಫ್ತು / ಆಮದು', 'ತ್ರೈಮಾಸಿಕ ವರದಿಗಳು', 'ಸ್ಟೇಟ್‌ಮೆಂಟ್ ಏಜೆಂಟ್',
    'ಇತ್ತೀಚೆಗೆ ಅಳಿಸಿದವು', 'ಚಟುವಟಿಕೆ ಲಾಗ್', 'ಹುಡುಕಿ', 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು', 'ಮುಖ್ಯ ಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ', 'ಲಾಗ್ ಔಟ್', 'ಸೈನ್ ಇನ್:', 'ಸದಸ್ಯರ ಪ್ರಕಾರ', 'ವರ್ಗದ ಪ್ರಕಾರ', 'ಮುಂಬರುವವು',
    'ಆಸ್ತಿಗಳು', 'ಪ್ರದರ್ಶನ', 'ಭಾಷೆ', 'ಥೀಮ್', 'ಇಮೇಲ್‌ಗಳನ್ನು ಈಗ ಪರಿಶೀಲಿಸಿ', 'ಕುಟುಂಬದ ಕರೆನ್ಸಿ'],
  es: ['Familia', 'Patrimonio neto', 'consolidado', 'Añadir bien', 'Documentos', 'Lista de documentos', 'Recordatorios', 'Exportar / Importar', 'Informes trimestrales', 'Agente de extractos',
    'Eliminados recientemente', 'Registro de actividad', 'Buscar', 'Ajustes', 'Volver a la página principal', 'Cerrar sesión', 'Sesión iniciada como', 'Por miembro', 'Por categoría', 'Próximamente',
    'activos', 'Pantalla', 'Idioma', 'Tema', 'Revisar correos ahora', 'Moneda de la familia'],
  fr: ['Famille', 'Patrimoine net', 'consolidé', 'Ajouter un bien', 'Documents', 'Liste des documents', 'Rappels', 'Exporter / Importer', 'Rapports trimestriels', 'Agent des relevés',
    'Supprimés récemment', "Journal d'activité", 'Rechercher', 'Paramètres', 'Retour à la page principale', 'Se déconnecter', 'Connecté en tant que', 'Par membre', 'Par catégorie', 'À venir',
    'biens', 'Affichage', 'Langue', 'Thème', 'Vérifier les e-mails', 'Devise de la famille'],
  de: ['Familie', 'Nettovermögen', 'konsolidiert', 'Vermögenswert hinzufügen', 'Dokumente', 'Dokumenten-Checkliste', 'Erinnerungen', 'Export / Import', 'Quartalsberichte', 'Kontoauszugs-Agent',
    'Zuletzt gelöscht', 'Aktivitätsprotokoll', 'Suchen', 'Einstellungen', 'Zurück zur Hauptseite', 'Abmelden', 'Angemeldet als', 'Nach Mitglied', 'Nach Kategorie', 'Demnächst',
    'Vermögenswerte', 'Anzeige', 'Sprache', 'Design', 'E-Mails jetzt prüfen', 'Familienwährung'],
  pt: ['Família', 'Patrimônio líquido', 'consolidado', 'Adicionar bem', 'Documentos', 'Lista de documentos', 'Lembretes', 'Exportar / Importar', 'Relatórios trimestrais', 'Agente de extratos',
    'Excluídos recentemente', 'Registro de atividades', 'Pesquisar', 'Configurações', 'Voltar à página principal', 'Sair', 'Conectado como', 'Por membro', 'Por categoria', 'Em breve',
    'bens', 'Exibição', 'Idioma', 'Tema', 'Verificar e-mails agora', 'Moeda da família'],
  zh: ['家庭', '净资产', '合并', '添加资产', '文件', '文件清单', '提醒', '导出 / 导入', '季度报告', '对账单助手',
    '最近删除', '活动日志', '搜索', '设置', '返回主页', '退出登录', '当前登录', '按成员', '按类别', '即将到期',
    '项资产', '显示', '语言', '主题', '立即检查邮件', '家庭货币'],
};

let deviceLang: Lang | undefined;
let current: () => Lang = () => deviceLang ?? 'en';
/** The vault service registers where the family's chosen language lives. */
export function useLanguageFrom(fn: () => Lang | undefined) {
  current = () => fn() ?? deviceLang ?? 'en';
}
/** Language picked on this device before signing in (home page). */
export function setDeviceLanguage(l: Lang | undefined) {
  deviceLang = l;
}
export function currentLanguage(): Lang {
  return current();
}

export function t(key: TKey, lang: Lang = current()): string {
  const i = KEYS.indexOf(key);
  return ROWS[lang]?.[i] || ROWS.en[i];
}

export const LANGUAGES: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' }, { id: 'hi', label: 'हिन्दी' }, { id: 'te', label: 'తెలుగు' }, { id: 'ta', label: 'தமிழ்' }, { id: 'kn', label: 'ಕನ್ನಡ' },
  { id: 'es', label: 'Español' }, { id: 'fr', label: 'Français' }, { id: 'de', label: 'Deutsch' }, { id: 'pt', label: 'Português' }, { id: 'zh', label: '中文' },
];

/** For tests: every language has every text. */
export const I18N_TABLE = { KEYS, ROWS };

// ---------------------------------------------------------------------------------------------
// Every other text in the app: looked up by its English wording in PHRASES (src/lib/phrases.ts).
// Wording with {placeholders} also matches texts that contain names, numbers or amounts.
import { PHRASES } from './phrases';

const ORDER: Lang[] = ['hi', 'te', 'ta', 'kn', 'es', 'fr', 'de', 'pt', 'zh'];
type Pattern = { re: RegExp; names: string[]; out: string[] };
let exact: Partial<Record<Lang, Map<string, string>>> = {};
let patterns: Pattern[] | undefined;
/** Texts shown in a non-English language that have no translation yet (used by the coverage test). */
export const MISSING = new Set<string>();
(globalThis as any).__avMissing = MISSING;

function table(lang: Lang) {
  let m = exact[lang];
  if (!m) {
    const i = ORDER.indexOf(lang);
    m = new Map(PHRASES.map((row) => [row[0], row[i + 1]]));
    exact[lang] = m;
  }
  return m;
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function allPatterns() {
  if (!patterns)
    patterns = PHRASES.filter((r) => /\{\w+\}/.test(r[0])).map((r) => {
      const names: string[] = [];
      const src = r[0].split(/(\{\w+\})/).map((part) => {
        const m = part.match(/^\{(\w+)\}$/);
        if (m) {
          names.push(m[1]);
          return '(.+?)';
        }
        return esc(part);
      });
      return { re: new RegExp(`^${src.join('')}$`, 's'), names, out: r.slice(1) };
    });
  return patterns;
}
// Leading icons/emoji and trailing marks (" *", ":") are kept as they are.
const EDGE = /^([^\p{L}\p{N}"“(]*)(.*?)(\s*[*:：]?\s*)$/su;

const cache: Partial<Record<Lang, Map<string, string>>> = {};
/** Translates one piece of UI text into the current language (English text is returned unchanged). */
export function tr(text: string, lang: Lang = current()): string {
  if (lang === 'en' || !text || typeof text !== 'string') return text;
  const c = (cache[lang] ??= new Map());
  const done = c.get(text);
  if (done != null) return done;
  const out = translate(text, lang);
  if (c.size > 5000) c.clear();
  c.set(text, out);
  return out;
}

function translate(text: string, lang: Lang): string {
  const m = text.match(EDGE);
  if (!m || !m[2]) return text;
  const [, pre, core, post] = m;
  const hit = table(lang).get(core);
  if (hit) return pre + hit + post;
  const i = ORDER.indexOf(lang);
  for (const p of allPatterns()) {
    const mm = core.match(p.re);
    if (!mm) continue;
    let out = p.out[i];
    p.names.forEach((n, k) => {
      const v = mm[k + 1];
      // Filled-in values are translated too when they are app words (e.g. "Missing: {list}").
      out = out.split(`{${n}}`).join(v.length < core.length ? tr(v, lang) : v);
    });
    return pre + out + post;
  }
  if (/[A-Za-z]{2,}/.test(core)) MISSING.add(core);
  return text;
}

/** Translates a wording with {placeholders} and fills them in: trf('{n} documents saved', { n: 3 }). */
export function trf(template: string, vars: Record<string, string | number>, lang: Lang = current()): string {
  const i = ORDER.indexOf(lang);
  const row = lang === 'en' ? undefined : PHRASES.find((r) => r[0] === template);
  const base = row ? row[i + 1] : template;
  return base.replace(/\{(\w+)\}/g, (_, k) => {
    const v = vars[k];
    return v == null ? '' : typeof v === 'string' ? tr(v, lang) : String(v);
  });
}
