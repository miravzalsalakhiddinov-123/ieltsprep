"""Pass 3: classify exercises and produce the final course package."""
import json, os, re, shutil
from PIL import Image

C = json.load(open('course_raw.json'))
EX = {e['key']: e for e in C['exercises']}
OUT = 'out/ielts-task1-uz'
os.makedirs(OUT + '/images', exist_ok=True)

def plain(md):
    return re.sub(r'[*_]', '', md)

used_images = set()

def blocks_images(blocks):
    for b in blocks:
        if b['type'] == 'image':
            used_images.add(b['src'])

final_ex = {}
for m in C['modules']:
    for L in m['lessons']:
        ex_in_lesson = [b['ref'] for b in L['blocks'] if b['type'] == 'exercise']
        new_blocks = []
        for b in L['blocks']:
            if b['type'] != 'exercise':
                new_blocks.append(b); continue
            e = EX[b['ref']]
            later = ex_in_lesson[ex_in_lesson.index(b['ref']) + 1:]
            # A heading-level "practice" that only introduces the tasks below it is lesson text, not an exercise.
            if not e['items'] and later:
                if e['title'] != L['title']:
                    new_blocks.append({'type': 'h3', 'text': e['title']})
                new_blocks.extend(e['intro'])
                continue
            out = {'key': e['key'], 'title': e['title'], 'intro': e['intro'], 'after': e.get('after', [])}
            intro_text = [x for x in e['intro'] if x['type'] == 'p' and x['text'].startswith('___')]
            if intro_text:  # ordering task (book p.78)
                out['type'] = 'order'
                out['intro'] = [x for x in e['intro'] if not (x['type'] == 'p' and x['text'].startswith('___'))]
                out['options'] = [x['text'].lstrip('_ ').strip() for x in intro_text]
                out['answer_key'] = None  # filled below from the book's own answer
            elif not e['items']:
                out['type'] = 'short'
                out['items'] = [{'prompt': [], 'inputs': 1, 'rows': 8}]
            elif len(e['items']) == 1 and e['items'][0]['lines'] >= 10:
                out['type'] = 'writing'
                out['task'] = 'task1'
                out['prompt'] = e['items'][0]['prompt']
                out['min_words'] = 150 if (re.match(r'\d+-topshiriq', e['title']) or 'Yakuniy' in e['title']) else 0
            else:
                out['type'] = 'short'
                out['items'] = [{'prompt': it['prompt'], 'inputs': it['inputs'],
                                 'rows': max(1, min(8, round(it['lines'] / max(1, it['inputs']))))} for it in e['items']]
            for part in ('intro', 'after', 'prompt'):
                blocks_images(out.get(part, []))
            for it in out.get('items', []):
                blocks_images(it['prompt'])
            final_ex[e['key']] = out
            new_blocks.append(b)
        L['blocks'] = new_blocks
        blocks_images(new_blocks)

# Answer key for the ordering task comes from the book's "Проверим наш ответ" paragraph.
for m in C['modules']:
    for L in m['lessons']:
        refs = [b['ref'] for b in L['blocks'] if b['type'] == 'exercise']
        for r in refs:
            ex = final_ex[r]
            if ex['type'] != 'order':
                continue
            idx = next(i for i, b in enumerate(L['blocks']) if b.get('ref') == r)
            answer = None
            for b in L['blocks'][idx:]:
                if b['type'] == 'callout' and all(plain(o)[:30] in plain(' '.join(b['paras'])) for o in ex['options']):
                    answer = plain(' '.join(b['paras']))
                    break
            if answer:
                order = sorted(range(len(ex['options'])), key=lambda i: answer.find(plain(ex['options'][i])[:30]))
                ex['answer_key'] = order  # option indexes in the correct sequence
            print('order key', ex['title'], ex['answer_key'])

# Lesson ids, search text, estimated reading time.
def block_text(b):
    t = b['type']
    if t in ('p', 'label', 'h3'): return b['text']
    if t == 'list': return ' '.join(b['items'])
    if t == 'callout': return ' '.join(b['paras'])
    if t == 'examples': return ' '.join(i['text'] for i in b['items'])
    if t == 'table': return ' '.join(' '.join(r) for r in b['rows'])
    return ''

course = {
    'slug': 'ielts-task1-uz',
    'title': 'TASK 1 — Guidebook & Workbook (O‘zbekcha)',
    'subtitle': 'IELTS Academic Writing',
    'author': 'Miravzal Salakhiddinov — Writing 8.5',
    'language': 'uz',
    'description': "IELTS Academic Writing Task 1 bo'yicha o'zbek tilidagi qo'llanma: grafiklarni o'qishdan to'liq hisobotgacha — Change Charts, Process, Maps va Comparative Charts, har bir mavzudan keyin amaliyot bilan.",
    'modules': []
}
for mi, m in enumerate(C['modules']):
    mod = {'label': m['label'], 'title': m['title'], 'lessons': []}
    for li, L in enumerate(m['lessons']):
        text = ' '.join(plain(block_text(b)) for b in L['blocks'])
        for b in L['blocks']:
            if b['type'] == 'exercise':
                e = final_ex[b['ref']]
                text += ' ' + e['title']
        words = len(text.split())
        mod['lessons'].append({'key': f'm{mi}-l{li}', 'title': L['title'], 'source_page': L['page'], 'blocks': L['blocks'],
                               'minutes': max(2, round(words / 160))})
    course['modules'].append(mod)
course['exercises'] = list(final_ex.values())

# Optimise images: WebP, max 1200px wide.
mapping = {}
for name in sorted(used_images):
    src = os.path.join('images', name)
    im = Image.open(src)
    if im.mode in ('P', 'LA'):
        im = im.convert('RGBA')
    if im.mode == 'CMYK':
        im = im.convert('RGB')
    if im.width > 1200:
        im = im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS)
    base = os.path.splitext(name)[0] + '.webp'
    im.save(os.path.join(OUT, 'images', base), 'WEBP', quality=86, method=6)
    mapping[name] = base
    # remember intrinsic size for layout
def remap(blocks):
    for b in blocks:
        if b['type'] == 'image':
            b['src'] = mapping[b['src']]
for mod in course['modules']:
    for L in mod['lessons']:
        remap(L['blocks'])
for e in course['exercises']:
    for part in ('intro', 'after', 'prompt'):
        remap(e.get(part, []))
    for it in e.get('items', []):
        remap(it['prompt'])

json.dump(course, open(os.path.join(OUT, 'course.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
from collections import Counter
print('modules', len(course['modules']), 'lessons', sum(len(m['lessons']) for m in course['modules']),
      'exercises', Counter(e['type'] for e in course['exercises']), 'images', len(mapping))
tot = sum(os.path.getsize(os.path.join(OUT, 'images', f)) for f in os.listdir(OUT + '/images'))
print('images size', round(tot / 1024), 'KB; course.json', round(os.path.getsize(OUT + '/course.json') / 1024), 'KB')
