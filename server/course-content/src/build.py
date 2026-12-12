#!/usr/bin/env python3
"""Builds bundled course.json files from the plain-text sources in this folder.

Run:  python3 server/course-content/src/build.py

Each course has a folder here (e.g. speaking-part2-ru/) with course.txt (meta)
and one or more *.txt module files, read in name order.

Source format (one directive per line; blank lines are ignored):
  # MODULE: <label> | <title>        new module (label optional)
  ## <lesson title>                   new lesson
  h: text                             sub-heading
  p: text                             paragraph (**bold**, *italic*)
  c: text                             callout box (consecutive c: lines = one box)
  - text                              bullet list (consecutive lines = one list)
  +: text / x: text / o: text         good / wrong / neutral example (consecutive = one group)
  th: a | b | c                       table header row, then
  tr: a | b | c                       table rows
  v: english | русский | example      vocabulary entry (consecutive = one vocab list)
  vt: title                           optional title for the next vocab list
  card: Describe ... || You should say: || bullet || bullet   cue card (practice timer)
  m: label | text                     model answer section (consecutive = one model answer)
  mt: title                           title for the next model answer
  ---                                 divider

  EX choice: title                    quiz (auto-marked)
    q: prompt | *right | wrong | wrong
  EX short: title                     short answers; answers after || separated by /
    i: prompt || answer / alt answer  (no answer = checked by the teacher)
    ii: prompt                        long answer (3 rows), teacher-checked
  EX order: title                     put in order (write lines in the right order)
    l: line
  EX writing: title | task2 | 250     essay for the teacher to correct
    w: prompt paragraph
  intro: text                         instruction paragraph for the current exercise
  END                                 closes the exercise
"""
import json, os, random, re, sys, glob

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_ROOT = os.path.dirname(HERE)


def parse_course(folder):
    meta = {}
    for line in open(os.path.join(folder, 'course.txt'), encoding='utf-8'):
        if ':' in line:
            k, v = line.split(':', 1)
            meta[k.strip()] = v.strip()
    modules, exercises = [], []
    files = sorted(f for f in glob.glob(os.path.join(folder, '*.txt')) if not f.endswith('course.txt'))
    mod = lesson = ex = None
    run = None  # (kind, block) for consecutive-line blocks
    vt = mt = None
    rnd = random.Random(7)

    def target():
        return ex['_blocks'] if ex is not None and ex.get('_in_intro') else lesson['blocks']

    def flush():
        nonlocal run
        run = None

    def add(block):
        flush()
        lesson['blocks'].append(block)

    for fname in files:
        for raw in open(fname, encoding='utf-8'):
            line = raw.rstrip('\n')
            s = line.strip()
            if not s or s.startswith('//'):
                continue
            if s.startswith('# MODULE:'):
                flush()
                body = s[len('# MODULE:'):].strip()
                label, title = (body.split('|', 1) + [''])[:2] if '|' in body else ('', body)
                mod = {'label': label.strip() or None, 'title': (title or label).strip(), 'lessons': []}
                if '|' not in body:
                    mod['label'] = None; mod['title'] = body
                modules.append(mod)
                continue
            if s.startswith('## '):
                flush()
                lesson = {'key': f"m{len(modules)}-l{len(mod['lessons'])}", 'title': s[3:].strip(), 'blocks': []}
                mod['lessons'].append(lesson)
                continue
            if s.startswith('EX '):
                flush()
                kind, title = s[3:].split(':', 1)
                kind = kind.strip(); title = title.strip()
                key = f"{lesson['key']}-e{sum(1 for b in lesson['blocks'] if b['type'] == 'exercise')}"
                ex = {'key': key, 'type': kind, 'title': title, 'intro': [], 'after': []}
                if kind == 'writing':
                    parts = [p.strip() for p in title.split('|')]
                    ex['title'] = parts[0]
                    ex['task'] = parts[1] if len(parts) > 1 else 'task2'
                    ex['min_words'] = int(parts[2]) if len(parts) > 2 else 250
                    ex['prompt'] = []
                if kind == 'choice': ex['questions'] = []
                if kind == 'short': ex['items'] = []
                if kind == 'order': ex['_lines'] = []
                lesson['blocks'].append({'type': 'exercise', 'ref': key})
                continue
            if s == 'END':
                if ex is not None:
                    if ex['type'] == 'order':
                        lines = ex.pop('_lines')
                        idx = list(range(len(lines)))
                        while True:
                            rnd.shuffle(idx)
                            if idx != sorted(idx) or len(idx) < 2: break
                        ex['options'] = [lines[i] for i in idx]
                        ex['answer_key'] = [idx.index(i) for i in range(len(lines))]
                    exercises.append(ex)
                ex = None
                flush()
                continue
            if ex is not None:
                tag, _, val = s.partition(':')
                val = val.strip()
                if tag == 'intro':
                    ex['intro'].append({'type': 'p', 'text': val})
                elif tag == 'q':
                    parts = [p.strip() for p in val.split('|')]
                    opts, correct = [], None
                    for i, o in enumerate(parts[1:]):
                        if o.startswith('*'): correct = i; o = o[1:].strip()
                        opts.append(o)
                    if correct is None: raise SystemExit(f'{fname}: no * answer in {val}')
                    # shuffle options so the answer is not always first
                    order = list(range(len(opts))); rnd.shuffle(order)
                    ex['questions'].append({'prompt': parts[0], 'options': [opts[i] for i in order], 'correct': order.index(correct)})
                elif tag == 'i':
                    prompt, _, ans = val.partition('||')
                    item = {'prompt': [{'type': 'p', 'text': prompt.strip()}], 'inputs': 1, 'rows': 1}
                    if ans.strip():
                        item['answers'] = [[a.strip() for a in ans.split('/') if a.strip()]]
                    ex['items'].append(item)
                elif tag == 'ii':
                    ex['items'].append({'prompt': [{'type': 'p', 'text': val}], 'inputs': 1, 'rows': 3})
                elif tag == 'l':
                    ex['_lines'].append(val)
                elif tag == 'w':
                    ex['prompt'].append({'type': 'p', 'text': val})
                else:
                    raise SystemExit(f'{fname}: unknown exercise line: {s}')
                continue

            tag, _, val = s.partition(':')
            val = val.strip()
            if s == '---':
                add({'type': 'divider'}); continue
            if s.startswith('- '):
                if run and run[0] == 'list': run[1]['items'].append(s[2:].strip())
                else:
                    b = {'type': 'list', 'items': [s[2:].strip()]}; add(b); run = ('list', b)
                continue
            if tag == 'h': add({'type': 'h3', 'text': val})
            elif tag == 'p': add({'type': 'p', 'text': val})
            elif tag == 'c':
                if run and run[0] == 'callout': run[1]['paras'].append(val)
                else:
                    b = {'type': 'callout', 'paras': [val]}; add(b); run = ('callout', b)
            elif tag in ('+', 'x', 'o'):
                kind = {'+': 'good', 'x': 'bad', 'o': 'muted'}[tag]
                if run and run[0] == 'examples': run[1]['items'].append({'kind': kind, 'text': val})
                else:
                    b = {'type': 'examples', 'items': [{'kind': kind, 'text': val}], 'boxed': True}; add(b); run = ('examples', b)
            elif tag in ('th', 'tr'):
                cells = [c.strip() for c in val.split('|')]
                if run and run[0] == 'table' and tag == 'tr': run[1]['rows'].append(cells)
                else:
                    b = {'type': 'table', 'rows': [cells], 'header': tag == 'th'}; add(b); run = ('table', b)
            elif tag == 'vt':
                vt = val
            elif tag == 'v':
                parts = [p.strip() for p in val.split('|')]
                item = {'en': parts[0], 'tr': parts[1] if len(parts) > 1 else ''}
                if len(parts) > 2 and parts[2]: item['ex'] = parts[2]
                if run and run[0] == 'vocab': run[1]['items'].append(item)
                else:
                    b = {'type': 'vocab', 'items': [item]}
                    if vt: b['title'] = vt; vt = None
                    add(b); run = ('vocab', b)
            elif tag == 'card':
                parts = [p.strip() for p in val.split('||')]
                b = {'type': 'cuecard', 'topic': parts[0], 'points': [p for p in parts[1:] if p]}
                add(b)
            elif tag == 'mt':
                mt = val
            elif tag == 'm':
                label, _, text = val.partition('|')
                sec = {'label': label.strip(), 'text': text.strip()}
                if run and run[0] == 'model': run[1]['parts'].append(sec)
                else:
                    b = {'type': 'model', 'parts': [sec]}
                    if mt: b['title'] = mt; mt = None
                    add(b); run = ('model', b)
            else:
                raise SystemExit(f'{fname}: unknown line: {s}')

    for e in exercises:
        if not e['intro']: e.pop('intro')
    course = {
        'slug': os.path.basename(folder), 'title': meta['title'], 'subtitle': meta.get('subtitle'),
        'author': meta.get('author'), 'language': meta.get('language', 'ru'),
        'description': meta.get('description'), 'modules': modules, 'exercises': exercises,
    }
    return course


def main():
    for folder in sorted(glob.glob(os.path.join(HERE, '*/'))):
        folder = folder.rstrip('/')
        if not os.path.exists(os.path.join(folder, 'course.txt')):
            continue
        course = parse_course(folder)
        out = os.path.join(OUT_ROOT, course['slug'])
        os.makedirs(out, exist_ok=True)
        with open(os.path.join(out, 'course.json'), 'w', encoding='utf-8') as f:
            json.dump(course, f, ensure_ascii=False, indent=1)
        nl = sum(len(m['lessons']) for m in course['modules'])
        print(f"{course['slug']}: {len(course['modules'])} modules, {nl} lessons, {len(course['exercises'])} exercises")


if __name__ == '__main__':
    main()
