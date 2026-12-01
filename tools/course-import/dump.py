import json,sys
C=json.load(open(sys.argv[1] if len(sys.argv)>1 else 'course_raw.json'))
EX={e['key']:e for e in C['exercises']}
def b2s(b, ind=''):
    t=b['type']
    if t in ('p','label'): return f"{ind}{'[label] ' if t=='label' else ''}{b['text']}"
    if t=='h3': return f"{ind}### {b['text']}"
    if t=='list': return '\n'.join(f"{ind}  • {x}" for x in b['items'])
    if t=='callout': return '\n'.join(f"{ind}  ▌ {x}" for x in b['paras'])
    if t=='examples': return '\n'.join(f"{ind}  {'✅' if i['kind']=='good' else '❌' if i['kind']=='bad' else '·'+i['kind']} {i['text']}" for i in b['items'])
    if t=='table': return '\n'.join(f"{ind}  | " + ' | '.join(r) for r in b['rows'])
    if t=='image': return f"{ind}  [IMG {b['src']} {b['w']}x{b['h']}]"
    if t=='lines': return f"{ind}  [___ x{b['count']}]"
    if t=='exercise':
        e=EX[b['ref']]; s=[f"{ind}  ==== EXERCISE ({e['type']}) {e['title']}"]
        for x in e.get('intro',[]): s.append(b2s(x, ind+'    intro: '))
        for k,it in enumerate(e['items']):
            s.append(f"{ind}    -- item {k+1} inputs={it['inputs']} lines={it['lines']}")
            for x in it['prompt']: s.append(b2s(x, ind+'       '))
        for x in e.get('after',[]): s.append(b2s(x, ind+'    after: '))
        return '\n'.join(s)
    return f"{ind}?{t}"
for m in C['modules']:
    print(f"\n######## {m['label']} {m['title']}")
    for L in m['lessons']:
        print(f"\n== {L['title']} (p{L['page']})")
        for b in L['blocks']: print(b2s(b))
