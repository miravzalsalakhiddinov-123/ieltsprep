#!/usr/bin/env python3
"""Builds grammar.json from the src/*.txt files (one unit per '@' block)."""
import json, glob, os, re, sys
here = os.path.dirname(os.path.abspath(__file__))
cats, units, errs = [], [], []
for path in sorted(glob.glob(os.path.join(here, 'src', '*.txt'))):
    cat = None; u = None; pend = None
    for ln, raw in enumerate(open(path, encoding='utf-8'), 1):
        line = raw.rstrip('\n')
        if not line.strip(): continue
        where = f'{os.path.basename(path)}:{ln}'
        if line.startswith('## '):
            key, en, ru, uz = [x.strip() for x in line[3:].split('|')]
            cat = {'key': key, 'title': {'en': en, 'ru': ru, 'uz': uz}}; cats.append(cat); continue
        if line.startswith('@ '):
            num, title = [x.strip() for x in line[2:].split('|', 1)]
            u = {'id': int(num), 'cat': cat['key'], 'en': title, 'title': {}, 'form': '', 'rules': [], 'examples': [], 'mistakes': [], 'quiz': []}
            units.append(u); continue
        if u is None: errs.append(f'{where}: line outside a unit'); continue
        if line.startswith('ru: '): u['title']['ru'] = line[4:].strip()
        elif line.startswith('uz: '): u['title']['uz'] = line[4:].strip()
        elif line.startswith('form: '): u['form'] = line[6:].strip()
        elif line.startswith('*ru '): pend = line[4:].strip()
        elif line.startswith('*uz '):
            if pend is None: errs.append(f'{where}: *uz without *ru')
            u['rules'].append({'ru': pend, 'uz': line[4:].strip()}); pend = None
        elif line.startswith('e: '): u['examples'].append(line[3:].strip())
        elif line.startswith('x: '):
            if '=>' not in line: errs.append(f'{where}: mistake without =>'); continue
            w, r = line[3:].split('=>', 1); u['mistakes'].append({'wrong': w.strip(), 'right': r.strip()})
        elif line.startswith('?: '):
            if '||' not in line: errs.append(f'{where}: question without ||'); continue
            q, opts = line[3:].split('||', 1); opts = [o.strip() for o in opts.split('|')]
            if len(opts) < 2 or len(set(opts)) != len(opts): errs.append(f'{where}: bad options')
            u['quiz'].append({'q': q.strip(), 'options': opts})   # options[0] is the answer
        else: errs.append(f'{where}: unknown line: {line[:40]}')
for u in units:
    for k in ('ru', 'uz'):
        if k not in u['title']: errs.append(f'unit {u["id"]}: no {k} title')
    if not u['rules']: errs.append(f'unit {u["id"]}: no rules')
    if len(u['quiz']) < 3: errs.append(f'unit {u["id"]}: few questions')
ids = [u['id'] for u in units]
dups = sorted({i for i in ids if ids.count(i) > 1})
if dups: errs.append(f'duplicate ids {dups}')
if errs: print('\n'.join(errs)); sys.exit(1)
# ---- full explanations (full/*.txt) replace the short rules of a unit ----
# @ <id>                       start of a unit
# tbl: head | head | head      a form table; row: cell | cell | cell
# §ru heading / §uz heading    a new section
# *ru text / *uz text          a paragraph
# e: English || ru || uz       an example with translations
# >ru/>uz compare box, !ru/!uz note for Uzbek/Russian speakers, ^ru/^uz IELTS tip
# x: wrong => right            common mistakes (replace the short list)
byid = {u['id']: u for u in units}
BOX = {'>': 'cmp', '!': 'note', '^': 'tip'}
for path in sorted(glob.glob(os.path.join(here, 'full', '*.txt'))):
    cur = None; sec = None; pend = None; mist = None
    for ln, raw in enumerate(open(path, encoding='utf-8'), 1):
        line = raw.rstrip('\n')
        if not line.strip() or line.startswith('#'): continue
        where = f'{os.path.basename(path)}:{ln}'
        if line.startswith('@ '):
            uid = int(line[2:].strip())
            cur = byid.get(uid)
            if not cur: errs.append(f'{where}: no unit {uid}'); continue
            cur['tables'] = []; cur['sections'] = []; sec = None; pend = None; mist = []
            cur['_mist'] = mist
            continue
        if cur is None: errs.append(f'{where}: line outside a unit'); continue
        if line.startswith('tbl: '):
            cur['tables'].append({'head': [c.strip() for c in line[5:].split('|')], 'rows': []})
        elif line.startswith('row: '):
            if not cur['tables']: errs.append(f'{where}: row before tbl'); continue
            cur['tables'][-1]['rows'].append([c.strip() for c in line[5:].split('|')])
        elif line.startswith('§ru '): pend = ('h', line[4:].strip())
        elif line.startswith('§uz '):
            if not pend or pend[0] != 'h': errs.append(f'{where}: §uz without §ru'); continue
            sec = {'h': {'ru': pend[1], 'uz': line[4:].strip()}, 'items': []}; cur['sections'].append(sec); pend = None
        elif line[:3] in ('*ru', '>ru', '!ru', '^ru') and line[3:4] == ' ':
            pend = (line[0], line[4:].strip())
        elif line[:3] in ('*uz', '>uz', '!uz', '^uz') and line[3:4] == ' ':
            if not pend or pend[0] != line[0]: errs.append(f'{where}: {line[:3]} without ru'); continue
            if sec is None: errs.append(f'{where}: text before first section'); continue
            sec['items'].append({'type': 'p' if line[0] == '*' else BOX[line[0]], 'ru': pend[1], 'uz': line[4:].strip()}); pend = None
        elif line.startswith('e: '):
            parts = [x.strip() for x in line[3:].split('||')]
            if len(parts) != 3: errs.append(f'{where}: example needs en || ru || uz'); continue
            if sec is None: errs.append(f'{where}: example before first section'); continue
            sec['items'].append({'type': 'ex', 'en': parts[0], 'ru': parts[1], 'uz': parts[2]})
        elif line.startswith('x: '):
            if '=>' not in line: errs.append(f'{where}: mistake without =>'); continue
            w, r = line[3:].split('=>', 1); mist.append({'wrong': w.strip(), 'right': r.strip()})
        else: errs.append(f'{where}: unknown line: {line[:40]}')
for u in units:
    m = u.pop('_mist', None)
    if m: u['mistakes'] = m
    if u.get('sections') is not None and not u['sections']: errs.append(f'unit {u["id"]}: full text has no sections')
if errs: print('\n'.join(errs)); sys.exit(1)
full_n = sum(1 for u in units if u.get('sections'))
units.sort(key=lambda u: u['id'])
json.dump({'categories': cats, 'units': units}, open(os.path.join(here, 'grammar.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f'{len(units)} units ({full_n} with full explanations), {len(cats)} categories, missing: {sorted(set(range(1, 146)) - set(ids))[:10]}')
