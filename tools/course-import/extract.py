"""Pass 1: PDF -> ordered token stream with styling, boxes, tables, images.

Token kinds:
  part        {"kind":"part","label":"ЧАСТЬ I","title":"..."}
  h2 / h3     {"text"}
  line        {"x","y","runs":[{"t","b","i","color"}],"box":bool,"page"}
  blank       answer line (underscores)
  image       {"file","w","h"}
  table       {"rows":[[cell,...],...],"header":bool}
"""
import json, os, re, hashlib
import pymupdf as fitz

SRC = 'book.pdf'
OUT_IMG = 'images'
os.makedirs(OUT_IMG, exist_ok=True)
doc = fitz.open(SRC)

BLUE_H = 0x2e74b5
ITEM_BLUE = 0x2e6ea6
GREEN = 0x1f7a1f
RED = 0xb00020
GREY = 0x999999

def color_name(c):
    return {GREEN: 'good', RED: 'bad', GREY: 'muted', ITEM_BLUE: 'item', BLUE_H: 'blue'}.get(c)

tokens = []
img_hashes = {}

def save_image(xref, page_no, idx):
    try:
        info = doc.extract_image(xref)
    except Exception:
        return None
    data = info['image']
    h = hashlib.md5(data).hexdigest()[:10]
    if h in img_hashes:
        return img_hashes[h]
    ext = info.get('ext', 'png')
    pix = None
    # Normalise odd formats (jpx, CMYK, masks) to PNG
    if ext not in ('png', 'jpeg', 'jpg') or info.get('smask'):
        pix = fitz.Pixmap(doc, xref)
        if info.get('smask'):
            try:
                mask = fitz.Pixmap(doc, info['smask'])
                pix = fitz.Pixmap(pix, mask)
            except Exception:
                pass
        if pix.n - pix.alpha >= 4:
            pix = fitz.Pixmap(fitz.csRGB, pix)
        ext = 'png'
        data = pix.tobytes('png')
    name = f'p{page_no:03d}-{idx}-{h}.{"jpg" if ext == "jpeg" else ext}'
    with open(os.path.join(OUT_IMG, name), 'wb') as f:
        f.write(data)
    img_hashes[h] = name
    return name

for pno in range(len(doc)):
    page = doc[pno]
    W = page.rect.width
    elems = []

    # callout boxes: light grey filled rectangles
    boxes = []
    for dr in page.get_drawings():
        f = dr.get('fill')
        r = dr['rect']
        if f and all(abs(x - 0.95) < 0.03 for x in f[:3]) and r.width > 150 and r.height > 8:
            boxes.append(r)
    def in_box(bbox):
        cx, cy = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
        return any(b.x0 - 2 <= cx <= b.x1 + 2 and b.y0 - 2 <= cy <= b.y1 + 2 for b in boxes)

    # tables
    table_rects = []
    try:
        tabs = page.find_tables()
        for t in tabs.tables:
            rows = t.extract()
            rows = [[(c or '').replace('\n', ' ').strip() for c in r] for r in rows]
            # Word layout tables used to place answer lines next to pictures are not data tables.
            if any('____' in c for r in rows for c in r):
                continue
            # drop columns that are empty in every row (spacer columns)
            if rows:
                ncol = max(len(r) for r in rows)
                rows = [r + [''] * (ncol - len(r)) for r in rows]
                keep = [j for j in range(ncol) if any(r[j] for r in rows)]
                rows = [[r[j] for j in keep] for r in rows]
            rows = [r for r in rows if any(r)]
            # rows that fill complementary columns are one visual row split by Word: merge them
            merged = []
            for r in rows:
                if merged and all(not (a and b) for a, b in zip(merged[-1], r)) and any(r) and any(merged[-1]) \
                        and sum(1 for c in merged[-1] if c) + sum(1 for c in r if c) <= len(r) \
                        and (sum(1 for c in merged[-1] if c) < 2 or sum(1 for c in r if c) < 2):
                    merged[-1] = [a or b for a, b in zip(merged[-1], r)]
                else:
                    merged.append(list(r))
            rows = merged
            # merged cells leave staggered empties: drop empty cells; short rows sit under a merged first cell
            compact = [[c for c in r if c] for r in rows]
            if compact and len(compact[0]) >= 2:
                w = max(len(r) for r in compact)
                if all(w - 1 <= len(r) <= w for r in compact):
                    rows = [([''] * (w - len(r))) + r for r in compact]
            if len(rows) >= 2 and max(len(r) for r in rows) >= 2:
                # header row = first row whose text is bold (or white on a dark fill)
                header = False
                try:
                    r0 = t.rows[0]
                    hb = fitz.Rect(r0.bbox)
                    spans = [sp for bl in page.get_text('dict', clip=hb)['blocks'] if bl['type'] == 0 for ln in bl['lines'] for sp in ln['spans'] if sp['text'].strip()]
                    header = bool(spans) and all((sp['flags'] & 16) or 'Bold' in sp['font'] or sp['color'] == 0xffffff for sp in spans)
                except Exception:
                    pass
                table_rects.append(fitz.Rect(t.bbox))
                elems.append({'kind': 'table', 'y': t.bbox[1], 'x': t.bbox[0], 'rows': rows, 'header': header})
    except Exception as e:
        pass
    def in_table(bbox):
        cx, cy = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
        return any(r.x0 - 1 <= cx <= r.x1 + 1 and r.y0 - 1 <= cy <= r.y1 + 1 for r in table_rects)

    # images
    for i, info in enumerate(page.get_image_info(xrefs=True)):
        bb = info['bbox']
        if bb[2] - bb[0] < 12 or bb[3] - bb[1] < 12:
            continue
        xref = info.get('xref')
        if not xref:
            continue
        name = save_image(xref, pno + 1, i)
        if name:
            elems.append({'kind': 'image', 'y': bb[1], 'x': bb[0], 'file': name,
                          'w': round(bb[2] - bb[0]), 'h': round(bb[3] - bb[1]), 'x1': bb[2]})

    d = page.get_text('dict')
    for b in d['blocks']:
        if b['type'] != 0:
            continue
        for l in b['lines']:
            spans = [s for s in l['spans']]
            text = ''.join(s['text'] for s in spans)
            if not text.strip():
                continue
            if in_table(l['bbox']):
                continue
            size = max(s['size'] for s in spans)
            col = spans[0]['color']
            if size >= 15.5 and col == BLUE_H:
                elems.append({'kind': 'h2', 'y': l['bbox'][1], 'x': l['bbox'][0], 'text': text.strip()})
                continue
            if 12.5 <= size < 15.5 and col == BLUE_H:
                elems.append({'kind': 'h3', 'y': l['bbox'][1], 'x': l['bbox'][0], 'text': text.strip()})
                continue
            if re.fullmatch(r'[\s_\.\d]*_{8,}[\s_]*', text) or re.fullmatch(r'\s*\d+\.\s*_{8,}\s*', text):
                elems.append({'kind': 'blank', 'y': l['bbox'][1], 'x': l['bbox'][0],
                              'num': (re.match(r'\s*(\d+)\.', text).group(1) if re.match(r'\s*\d+\.', text) else None)})
                continue
            runs = []
            for s in spans:
                if not s['text']:
                    continue
                runs.append({'t': s['text'], 'b': bool(s['flags'] & 16) or 'Bold' in s['font'],
                             'i': bool(s['flags'] & 2) or 'Italic' in s['font'],
                             'c': color_name(s['color']), 'size': round(s['size'], 1),
                             'sym': 'Symbol' in s['font'] or 'Emoji' in s['font']})
            elems.append({'kind': 'line', 'y': l['bbox'][1], 'y1': l['bbox'][3], 'x': l['bbox'][0],
                          'x1': l['bbox'][2], 'runs': runs, 'box': in_box(l['bbox']), 'size': round(size, 1)})

    # Part title pages: "ЧАСТЬ X" + big title
    texts = [e for e in elems if e['kind'] == 'line']
    part = next((e for e in texts if re.fullmatch(r'\s*ЧАСТЬ\s+[IVX]+\s*', ''.join(r['t'] for r in e['runs']))), None)
    if part:
        big = [e for e in texts if e is not part and e['size'] >= 15]
        title = ' '.join(''.join(r['t'] for r in e['runs']).strip() for e in big)
        tokens.append({'kind': 'part', 'label': ''.join(r['t'] for r in part['runs']).strip(), 'title': title, 'page': pno + 1})
        continue

    # Reading order: top-to-bottom, then left-to-right for items on the same row.
    elems.sort(key=lambda e: (round(e['y'] / 4), e['x']))
    for e in elems:
        e['page'] = pno + 1
        tokens.append(e)

json.dump(tokens, open('tokens.json', 'w'), ensure_ascii=False, indent=0)
print(len(tokens), 'tokens;', len(os.listdir(OUT_IMG)), 'images')
from collections import Counter
print(Counter(t['kind'] for t in tokens))
