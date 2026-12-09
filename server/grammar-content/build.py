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
units.sort(key=lambda u: u['id'])
json.dump({'categories': cats, 'units': units}, open(os.path.join(here, 'grammar.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f'{len(units)} units, {len(cats)} categories, missing: {sorted(set(range(1, 146)) - set(ids))[:10]}…')
