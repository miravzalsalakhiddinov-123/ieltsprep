import json, re
from collections import Counter
C=json.load(open('course_raw.json'))
src=open('book.txt').read()
def words(s): return re.findall(r"[A-Za-zА-Яа-яЁё0-9']+", s.lower())
out=[]
def walk(o):
    if isinstance(o,dict):
        for k,v in o.items():
            if k in ('src','type','kind','key','ref','lesson'): continue
            walk(v)
    elif isinstance(o,list):
        for v in o: walk(v)
    elif isinstance(o,str): out.append(o)
walk(C)
a=Counter(words(src)); b=Counter(words(' '.join(out)))
missing={w:c-b.get(w,0) for w,c in a.items() if c-b.get(w,0)>0}
tot=sum(a.values()); miss=sum(missing.values())
print('source words',tot,'missing',miss, f'{100*(1-miss/tot):.2f}% covered')
print(sorted(missing.items(), key=lambda x:-x[1])[:60])
