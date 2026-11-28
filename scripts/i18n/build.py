# Builds src/lib/phrases.ts from the *.txt tables here (English | hi | te | ta | kn | es | fr | de | pt | zh).
import glob, json, os, re, sys
here = os.path.dirname(os.path.abspath(__file__))
rows, seen, bad = [], {}, []
for f in sorted(glob.glob(os.path.join(here, '*.txt'))):
    for n, line in enumerate(open(f, encoding='utf-8'), 1):
        line = line.rstrip('\n')
        if not line.strip() or line.startswith('#'): continue
        parts = [p.strip() for p in line.split(' | ')]
        if len(parts) != 10: bad.append(f'{os.path.basename(f)}:{n} has {len(parts)} columns'); continue
        ph = sorted(re.findall(r'\{\w+\}', parts[0]))
        for i, p in enumerate(parts[1:], 1):
            if sorted(re.findall(r'\{\w+\}', p)) != ph: bad.append(f'{os.path.basename(f)}:{n} col {i} placeholders differ')
        if parts[0] in seen: continue
        seen[parts[0]] = 1
        rows.append(parts)
if bad: print('\n'.join(bad)); sys.exit(1)
out = os.path.join(here, '..', '..', 'src', 'lib', 'phrases.ts')
with open(out, 'w', encoding='utf-8') as o:
    o.write('// Translations of the app\'s texts (generated from scripts/i18n/*.txt by scripts/i18n/build.py; edit those files).\n')
    o.write('// Each row: English, then हिन्दी, తెలుగు, தமிழ், ಕನ್ನಡ, Español, Français, Deutsch, Português, 中文.\n')
    o.write('// {name}-style placeholders are filled in at run time. Texts not listed here stay in English.\n')
    o.write('type Row = [string, string, string, string, string, string, string, string, string, string];\n')
    o.write('export const PHRASES: Row[] = [\n')
    for r in rows: o.write('  ' + json.dumps(r, ensure_ascii=False) + ',\n')
    o.write('];\n')
print(len(rows), 'rows')
