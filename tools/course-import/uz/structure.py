"""Pass 2: token stream -> course JSON (modules -> lessons -> blocks, exercises)."""
import json, re

T = json.load(open('tokens.json'))

def run_md(r):
    t = r['t']
    if not t.strip():
        return t
    lead = t[:len(t) - len(t.lstrip())]
    trail = t[len(t.rstrip()):]
    core = t.strip()
    # escape our own markup characters
    core = core.replace('**', '∗∗')
    if r['b'] and r['i']:
        core = f'***{core}***'
    elif r['b']:
        core = f'**{core}**'
    elif r['i']:
        core = f'*{core}*'
    return lead + core + trail

def line_text(tok, md=True):
    if md:
        out = ''.join(run_md(r) for r in tok['runs'])
        out = re.sub(r'\*\*\s*\*\*', '', out)
        out = out.replace('** **', ' ')
        out = re.sub(r'\*\*(\s*)\*\*', r'\1', out)
        out = re.sub(r'(?<!\*)\*(\s*)\*(?!\*)', r'\1', out)
    else:
        out = ''.join(r['t'] for r in tok['runs'])
    return out.rstrip()

def plain(tok):
    return ''.join(r['t'] for r in tok['runs']).strip()

def line_color(tok):
    cs = [r['c'] for r in tok['runs'] if r['t'].strip() and not r.get('sym')]
    cs = [c for c in cs]
    if cs and all(c == 'good' for c in cs): return 'good'
    if cs and all(c == 'bad' for c in cs): return 'bad'
    if cs and all(c == 'muted' for c in cs): return 'muted'
    if cs and all(c == 'item' for c in cs): return 'item'
    return None

def join_md(a, b):
    """Join two wrapped lines, merging '**x** **y**' into '**x y**'."""
    a = a.rstrip(); b = b.lstrip()
    for m in ('***', '**', '*'):
        if a.endswith(m) and b.startswith(m) and not a.endswith(m + '*') and not b.startswith(m + '*'):
            return a[:-len(m)] + ' ' + b[len(m):]
    return a + ' ' + b

BULLET = re.compile(r'^\s*[●•▪◦○]\s*')
NUM = re.compile(r'^\s*(\d{1,2})[\.\)]\s+')
EX_TITLE = re.compile(r'^(Amaliyot|[AB] amaliyoti|№\s*\d+ amaliyot|\d+-topshiriq|Yakuniy amaliyot|Endi Bamboo)', re.I)

modules = []
cur_mod = {'label': '', 'title': "So'z boshi", 'lessons': []}
modules.append(cur_mod)
cur_lesson = None

def new_lesson(title, page):
    global cur_lesson
    cur_lesson = {'title': title, 'page': page, 'tokens': []}
    cur_mod['lessons'].append(cur_lesson)

for t in T:
    if t['kind'] == 'part':
        cur_mod = {'label': t['label'], 'title': t['title'], 'lessons': [], 'page': t['page']}
        modules.append(cur_mod)
        cur_lesson = None
        continue
    if t['kind'] == 'h2':
        # A long heading wrapped onto two lines arrives as two h2 tokens: join them.
        if cur_lesson is not None and not cur_lesson['tokens'] and cur_lesson['page'] == t['page'] and cur_mod['lessons'] and cur_mod['lessons'][-1] is cur_lesson:
            cur_lesson['title'] = cur_lesson['title'].rstrip() + ' ' + t['text'].strip()
            continue
        new_lesson(t['text'], t['page'])
        continue
    if cur_lesson is None:
        new_lesson('Обложка', t['page'])
    cur_lesson['tokens'].append(t)

# Drop the cover pseudo-lesson (title page) but keep its author line in course meta.
cover = None
if modules[0]['lessons'] and modules[0]['lessons'][0]['title'] == 'Обложка':
    cover = modules[0]['lessons'].pop(0)

# ---------- tokens -> blocks ----------
def para_blocks(tokens):
    """Turn a run of content tokens into display blocks (no exercises)."""
    blocks = []
    i = 0
    n = len(tokens)
    def push_text(kind, text, extra=None):
        b = {'type': kind, 'text': text}
        if extra: b.update(extra)
        blocks.append(b)
    while i < n:
        t = tokens[i]
        k = t['kind']
        if k == 'h3':
            blocks.append({'type': 'h3', 'text': t['text']}); i += 1; continue
        if k == 'image':
            blocks.append({'type': 'image', 'src': t['file'], 'w': t['w'], 'h': t['h']}); i += 1; continue
        if k == 'table':
            rows = t['rows']
            blocks.append({'type': 'table', 'rows': rows, 'header': bool(t.get('header'))}); i += 1; continue
        if k == 'blank':
            # a run of answer lines outside an exercise: keep as a writing space marker
            j = i
            while j < n and tokens[j]['kind'] == 'blank': j += 1
            blocks.append({'type': 'lines', 'count': j - i}); i = j; continue
        if k != 'line':
            i += 1; continue
        txt = plain(t)
        col = line_color(t)
        # Callout box: gather consecutive boxed lines
        if t.get('box'):
            group = []
            j = i
            while j < n and tokens[j]['kind'] == 'line' and tokens[j].get('box'):
                group.append(tokens[j]); j += 1
            blocks.extend(box_blocks(group))
            i = j; continue
        if col in ('good', 'bad', 'muted') or txt[:1] in ('✅', '❌', '✔', '✘', '✕', '✓'):
            items = []
            j = i
            while j < n and tokens[j]['kind'] == 'line' and not tokens[j].get('box') and (line_color(tokens[j]) in ('good', 'bad', 'muted') or plain(tokens[j])[:1] in ('✅', '❌', '✔', '✘', '✕', '✓')):
                items.append(example_item(tokens[j])); j += 1
            blocks.append({'type': 'examples', 'items': merge_examples(items)}); i = j; continue
        if BULLET.match(txt):
            items = []
            j = i
            while j < n and tokens[j]['kind'] == 'line' and not tokens[j].get('box'):
                tt = plain(tokens[j])
                if BULLET.match(tt):
                    items.append(BULLET.sub('', line_text(tokens[j])))
                elif items and tokens[j]['x'] > t['x'] + 4 and not NUM.match(tt):
                    items[-1] += ' ' + line_text(tokens[j]).strip()  # wrapped bullet line
                else:
                    break
                j += 1
            blocks.append({'type': 'list', 'items': [x.strip() for x in items]}); i = j; continue
        # paragraph: merge wrapped lines (same x, small vertical gap)
        text = line_text(t).strip()
        j = i + 1
        last = t
        while j < n:
            u = tokens[j]
            if u['kind'] != 'line' or u.get('box'): break
            ut = plain(u)
            if BULLET.match(ut) or NUM.match(ut) or line_color(u) in ('good', 'bad', 'muted', 'item'): break
            def all_bold(tok):
                rs = [r for r in tok['runs'] if r['t'].strip()]
                return bool(rs) and all(r['b'] for r in rs)
            if all_bold(u) != all_bold(last): break
            if u['page'] != last['page']:
                # continue paragraph across pages only if previous line ran to the margin
                if last.get('x1', 0) < 500: break
                # a short label-like line at the top of the next page starts something new
                if len(ut.split()) < 7 and not re.search(r'[.,;:!?)]$', ut): break
            elif u['y'] - last.get('y1', last['y'] + 12) > 4 or abs(u['x'] - last['x']) > 3: break
            text = join_md(text, line_text(u).strip())
            last = u; j += 1
        kind = 'p'
        if col == 'item': kind = 'label'
        text = re.sub(r'_{4,}', '', text)
        push_text(kind, re.sub(r'\s+', ' ', text).strip())
        i = j
    return blocks

def example_item(tok):
    txt = plain(tok)
    col = line_color(tok)
    sym = txt[:1]
    if sym in ('✅', '✔', '✓'): col = 'good'
    elif sym in ('❌', '✘'): col = 'bad'
    elif sym == '✕': col = col or 'muted'
    clean = re.sub(r'^[✅❌✔✘✕✓]\s*', '', line_text(tok, md=False).strip())
    return {'kind': col or 'neutral', 'text': clean, 'x': tok['x'], 'y': tok['y'], 'page': tok['page'], 'y1': tok.get('y1'),
            'sym': sym in ('✅', '❌', '✔', '✘', '✕', '✓')}

def merge_examples(items):
    """Join wrapped example lines (no leading symbol, same colour, directly below)."""
    out = []
    for it in items:
        if out and it['kind'] == out[-1]['kind'] and it['page'] == out[-1]['page'] and it['y'] - out[-1]['y1'] < 4 \
                and (it['x'] > out[-1]['x'] + 2 or (not it.get('sym') and out[-1].get('sym') is not None and not it['text'][:1].isupper())):
            out[-1]['text'] += ' ' + it['text']; out[-1]['y1'] = it['y1']
        else:
            out.append(dict(it))
    return [{'kind': o['kind'], 'text': o['text']} for o in out]

def box_blocks(group):
    """A grey box = callout. If it holds good/bad examples, render those inside it."""
    has_ex = any(line_color(g) in ('good', 'bad', 'muted') or plain(g)[:1] in ('✅', '❌', '✔', '✘', '✕', '✓') for g in group)
    if has_ex:
        items = merge_examples([example_item(g) for g in group])
        return [{'type': 'examples', 'items': items, 'boxed': True}]
    # merge wrapped lines into paragraphs inside the box
    paras = []
    for g in group:
        txt = line_text(g).strip()
        if paras and g['page'] == group_prev[0]['page'] and g['y'] - group_prev[0].get('y1', g['y']) < 4 and not BULLET.match(plain(g)):
            paras[-1] = join_md(paras[-1], txt)
        else:
            paras.append(txt)
        group_prev[0] = g
    return [{'type': 'callout', 'paras': [re.sub(r'\s+', ' ', p) for p in paras]}]
group_prev = [None]

def _box_blocks(group):
    group_prev[0] = group[0]
    return box_blocks_inner(group)

# fix: initialise group_prev per call
def box_blocks_wrapper(group):
    group_prev[0] = {'page': -1}
    return box_blocks(group)

# ---------- exercises ----------
exercises = []

def split_exercise(tokens):
    """Return (intro tokens, items) where items = [{'prompt': tokens, 'inputs': n, 'numbered': bool}]."""
    items = []
    prompt = []
    i = 0
    n = len(tokens)
    while i < n:
        t = tokens[i]
        if t['kind'] == 'blank':
            j = i
            nums = []
            while j < n:
                if tokens[j]['kind'] == 'blank':
                    if tokens[j].get('num'): nums.append(tokens[j]['num'])
                    j += 1; continue
                # a picture sitting in the left column beside the answer lines belongs to this item
                if tokens[j]['kind'] == 'image' and tokens[j].get('x1', 999) < tokens[i]['x'] + 2 and j + 1 < n and tokens[j + 1]['kind'] == 'blank':
                    prompt.append(tokens[j]); j += 1; continue
                if tokens[j]['kind'] == 'line' and not plain(tokens[j]) and j + 1 < n and tokens[j + 1]['kind'] == 'blank':
                    j += 1; continue
                break
            items.append({'prompt': prompt, 'lines': j - i, 'inputs': len(nums) if nums else 1})
            prompt = []
            i = j; continue
        prompt.append(t); i += 1
    return items, prompt  # trailing tokens after last blank

for mi, m in enumerate(modules):
    for li, L in enumerate(m['lessons']):
        toks = L['tokens']
        blocks = []
        segs = []  # (title or None, tokens, is_exercise)
        cur = [None, [], EX_TITLE.match(L['title']) is not None]
        for t in toks:
            if t['kind'] == 'h3':
                is_ex = EX_TITLE.match(t['text']) is not None
                segs.append(cur)
                cur = [t['text'], [], is_ex]
                continue
            cur[1].append(t)
        segs.append(cur)
        # Sub-headings inside a practice ("График 1…") that carry answer lines belong to that practice.
        merged_segs = []
        for seg in segs:
            title, stoks, is_ex = seg
            has_blank = any(t['kind'] == 'blank' for t in stoks)
            if not is_ex and title and has_blank and merged_segs and merged_segs[-1][2]:
                head = {'kind': 'line', 'runs': [{'t': title, 'b': True, 'i': False, 'c': 'item', 'size': 11, 'sym': False}],
                        'x': 63, 'x1': 400, 'y': -1, 'y1': -1, 'page': stoks[0]['page'] if stoks else 0, 'box': False, 'size': 11}
                merged_segs[-1][1].extend([head] + stoks)
                continue
            merged_segs.append([title, list(stoks), is_ex])
        segs = merged_segs
        for title, stoks, is_ex in segs:
            if not is_ex:
                if title: blocks.append({'type': 'h3', 'text': title})
                group_prev[0] = {'page': -1}
                blocks.extend(para_blocks(stoks))
                continue
            ex_title = title or L['title']
            items, trailing = split_exercise(stoks)
            ex = {'key': f'm{mi}-l{li}-e{len([e for e in exercises if e["lesson"] == (mi, li)])}', 'lesson': (mi, li),
                  'title': ex_title, 'module': m['title'], 'lesson_title': L['title']}
            if items:
                # intro = leading paragraphs of the first prompt until an item-like token
                first = items[0]['prompt']
                cut = 0
                for k, t in enumerate(first):
                    if t['kind'] in ('image', 'table'): break
                    if t['kind'] == 'line' and (NUM.match(plain(t)) or line_color(t) == 'item' or all(r['b'] for r in t['runs'] if r['t'].strip())): break
                    cut = k + 1
                # keep at least nothing; if everything is "intro", intro = all but the last paragraph
                if cut == len(first) and len(first) > 1:
                    cut = len(first) - 1
                intro = first[:cut]
                items[0]['prompt'] = first[cut:]
                # A worked example ("1. … ✅ …") before the first real task has no answer lines:
                # if a prompt holds several numbered sentences, everything before the last one is example text.
                for idx_it, it in enumerate(items):
                    nums = [k for k, t in enumerate(it['prompt']) if t['kind'] == 'line' and NUM.match(plain(t))]
                    if len(nums) > 1:
                        k = nums[-1]
                        if idx_it == 0:
                            intro = intro + it['prompt'][:k]
                        else:
                            items[idx_it - 1].setdefault('extra', []).extend(it['prompt'][:k])
                        it['prompt'] = it['prompt'][k:]
                group_prev[0] = {'page': -1}
                ex['intro'] = para_blocks(intro)
                ex['items'] = []
                for it in items:
                    group_prev[0] = {'page': -1}
                    pb = para_blocks(it['prompt'])
                    ex['items'].append({'prompt': pb, 'inputs': it['inputs'], 'lines': it['lines']})
                # Merge items whose label wrapped onto two lines beside the answer lines
                merged = []
                for it in ex['items']:
                    p0 = it['prompt']
                    if merged and p0 and p0[0]['type'] == 'label' and not re.match(r'\d', p0[0]['text'].strip('* ')) \
                            and len(merged[-1]['prompt']) == 1 and merged[-1]['prompt'][0]['type'] == 'label':
                        prev = merged[-1]
                        prev['prompt'][0]['text'] = prev['prompt'][0]['text'].rstrip() + ' ' + p0[0]['text'].strip()
                        prev['prompt'] += p0[1:]
                        prev['inputs'] += it['inputs']; prev['lines'] += it['lines']
                        continue
                    merged.append(it)
                ex['items'] = merged
                group_prev[0] = {'page': -1}
                ex['after'] = para_blocks(trailing)
                ex['type'] = 'short'
            else:
                group_prev[0] = {'page': -1}
                ex['intro'] = para_blocks(stoks)
                ex['items'] = []
                ex['after'] = []
                ex['type'] = 'writing' if re.match(r'\d+-topshiriq', ex_title) or 'Yakuniy' in ex_title or 'Bamboo' in ex_title or "to'liq Overview" in ex_title else 'short'
            exercises.append(ex)
            if title and not title == L['title']:
                pass
            blocks.append({'type': 'exercise', 'ref': ex['key']})
        L['blocks'] = blocks
        del L['tokens']

for e in exercises:
    e['lesson'] = list(e['lesson'])

json.dump({'modules': modules, 'exercises': exercises}, open('course_raw.json', 'w'), ensure_ascii=False, indent=1)
nl = sum(len(m['lessons']) for m in modules)
from collections import Counter
print(len(modules), 'modules', nl, 'lessons', len(exercises), 'exercises', Counter(e['type'] for e in exercises))
