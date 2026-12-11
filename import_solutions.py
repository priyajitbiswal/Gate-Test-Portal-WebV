#!/usr/bin/env python3
"""
import_solutions.py  -  attach solution PDFs (Made-Easy style: "Correct Answer" + "EXPLANATION" box
under every question) to tests that were already created by build_data.py.

For every test found in a solution PDF it
  * matches the test in data/<series>/ by its title (and checks the question count section by section),
  * writes the answer key into that test's meta.json  -> the test is auto-evaluated on submit,
  * saves every solution box as s001.png, s002.png ... -> shown in the Review on the result page,
  * re-scores attempts you already submitted for that test.

Usage
-----
    python import_solutions.py                       # every PDF in ./solutions  (only new / changed ones)
    python import_solutions.py --all                 # re-import every PDF in ./solutions
    python import_solutions.py my_folder/ x.pdf      # specific folders / files
    python import_solutions.py --series go           # series the PDFs belong to (default: go)

Put the GO Classes solution PDFs (GO_Classes_..._Solutions.pdf) in the "solutions" folder.
A PDF may contain one test or several (topic-wise bundles) - each test is found by its title.
Tests whose solutions are not available yet simply stay as they are (paste key manually).
Needs:  pip install pdfplumber
"""
import argparse, glob, json, logging, os, re, sqlite3, sys, time

logging.getLogger('pdfminer').setLevel(logging.ERROR)     # silence harmless font warnings

BASE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(BASE, 'data')
SOLDIR = os.path.join(BASE, 'solutions')
STAMP = os.path.join(DATA, 'solutions_imported.json')
DB = os.path.join(BASE, 'portal.db')
RES = 130                       # dpi of the solution images

ANS_RE = re.compile(r'^Correct Answer\s*:?\s*(.*)$')
DECL_RE = re.compile(r'(\d+)\s*Mins?\s+([\d.]+)\s+(\d+)')


def norm(s):
    return re.sub(r'[^A-Z0-9]', '', (s or '').upper())


def sec_name(s):
    return 'General Aptitude' if 'APTITUDE' in (s or '').upper() else 'Technical'


# ------------------------------------------------------------------ PDF parsing
def is_sol_box(r):
    c = r.get('non_stroking_color')
    if not isinstance(c, (list, tuple)) or len(c) < 1:
        return False
    v = c[0] if len(c) in (1, 3) else None
    if v is None or not (0.95 <= float(v) <= 0.995):
        return False
    if len(c) == 3 and (abs(c[0] - c[1]) > 0.01 or abs(c[1] - c[2]) > 0.01):
        return False
    return (r['x1'] - r['x0']) > 300 and r['x0'] < 80 and (r['bottom'] - r['top']) > 15


def parse_pdf(path):
    """-> list of tests: {title, declared, items:[{section, answer, page, bbox}]}"""
    import pdfplumber
    tests, cur, section = [], None, 'Technical'
    with pdfplumber.open(path) as pdf:
        for pn, page in enumerate(pdf.pages):
            lines = page.extract_text_lines(return_chars=True)
            ev = []
            # title lines (big font containing '|'), may wrap over 2 lines
            big = [l for l in lines if l['chars'] and max(ch['size'] for ch in l['chars']) >= 13]
            i = 0
            while i < len(big):
                l = big[i]; txt = l['text']; j = i + 1
                while j < len(big) and big[j]['top'] - big[j - 1]['bottom'] < 12:
                    txt += ' ' + big[j]['text']; j += 1
                if '|' in txt:
                    ev.append((l['top'], 0, 'T', re.sub(r'\s+', ' ', txt).strip()))
                i = j
            for l in lines:
                t = l['text'].strip()
                if t.upper() in ('APTITUDE', 'GENERAL APTITUDE', 'TECHNICAL', 'QUESTIONS', 'TECHNICAL SECTION', 'GENERAL APTITUDE SECTION'):
                    ev.append((l['top'], 1, 'S', t))
                m = DECL_RE.search(t)
                if m and 'Min' in t:
                    ev.append((l['top'], 1, 'D', int(m.group(3))))
            for r in page.rects:
                if is_sol_box(r):
                    inside = [l['text'].strip() for l in lines if l['top'] >= r['top'] - 1 and l['bottom'] <= r['bottom'] + 1]
                    ans = None
                    for t in inside:
                        m = ANS_RE.match(t)
                        if m:
                            ans = m.group(1).strip(); break
                    if ans is not None:
                        ev.append((r['top'], 2, 'A', (ans, (r['x0'], r['top'], r['x1'], r['bottom']))))
            ev.sort(key=lambda e: (e[0], e[1]))
            for _, _, kind, pl in ev:
                if kind == 'T':
                    cur = dict(title=pl, declared=None, items=[]); tests.append(cur); section = 'Technical'
                elif cur is None:
                    continue
                elif kind == 'D':
                    cur['declared'] = pl
                elif kind == 'S':
                    section = sec_name(pl)
                elif kind == 'A':
                    cur['items'].append(dict(section=section, answer=pl[0], page=pn, bbox=pl[1]))
    return [t for t in tests if t['items']]


# ------------------------------------------------------------------ answers
def to_key(qtype, raw):
    """'B; D' / '12.5' / '-2' -> (type, ans, rng) or None"""
    raw = raw.replace('−', '-').replace('–', '-').strip()
    num = re.fullmatch(r'-?\d+(?:\.\d+)?', raw)
    letters = sorted(set(re.findall(r'[A-D]', raw.upper()))) if re.fullmatch(r'[A-Da-d](\s*[;,&/ ]\s*[A-Da-d])*', raw) else []
    if qtype == 'NAT' and num:
        v = float(raw); d = len(raw.split('.')[1]) if '.' in raw else 0
        tol = 10 ** -d if d >= 2 else 0          # 2+ decimals: accept +/- 1 in the last place
        return 'NAT', (int(v) if v == int(v) else v), [round(v - tol, d), round(v + tol, d)]
    if letters:
        t = qtype if qtype in ('MCQ', 'MSQ') else ('MSQ' if len(letters) > 1 else 'MCQ')
        if t == 'MCQ' and len(letters) > 1:
            t = 'MSQ'
        return t, letters, None
    if num:      # numeric answer for a question labelled MCQ/MSQ -> treat as NAT
        v = float(raw)
        return 'NAT', (int(v) if v == int(v) else v), [v, v]
    return None


# ------------------------------------------------------------------ matching / writing
def load_metas(series):
    out = []
    for p in glob.glob(os.path.join(DATA, series, '*', 'meta.json')):
        with open(p) as f:
            out.append((p, json.load(f)))
    return out


def align(meta, items):
    """map solution items to meta questions by (section, order inside section). None if counts differ."""
    by_sec_m, by_sec_s = {}, {}
    for q in meta['questions']:
        by_sec_m.setdefault(q['section'], []).append(q)
    for it in items:
        by_sec_s.setdefault(it['section'], []).append(it)
    if set(by_sec_m) == set(by_sec_s) and all(len(by_sec_m[s]) == len(by_sec_s[s]) for s in by_sec_m):
        return [(q, it) for s in by_sec_m for q, it in zip(by_sec_m[s], by_sec_s[s])]
    if len(meta['questions']) == len(items):          # sections named differently - fall back to plain order
        return list(zip(meta['questions'], items))
    return None


def find_meta(metas, t):
    key = norm(t['title'])
    hits = [m for m in metas if norm(m[1]['title']) == key]
    if not hits:   # tolerate small title differences, but question count must agree
        hits = [m for m in metas if (norm(m[1]['title']) in key or key in norm(m[1]['title']))
                and len(m[1]['questions']) == len(t['items'])]
    return hits[0] if len(hits) == 1 else (hits[0] if hits and len({norm(h[1]['title']) for h in hits}) == 1 else None)


def save_png(img, path):
    from PIL import Image
    img.convert('P', palette=Image.Palette.ADAPTIVE, colors=64).save(path, optimize=True)


def apply_test(t, series, metas, log, get_img):
    """t = {title, items:[{section, answer}]};  get_img(i, item, dest_path) writes solution image i"""
    hit = find_meta(metas, t)
    if not hit:
        log(f'  ! no built test matches "{t["title"]}" ({len(t["items"])} Q) - build the questions first'); return None
    mpath, meta = hit
    pairs = align(meta, t['items'])
    if pairs is None:
        log(f'  ! {meta["id"]}: question count differs (test {len(meta["questions"])}, solutions {len(t["items"])}) - skipped'); return None
    out = os.path.dirname(mpath); bad = []
    index = {id(it): i for i, it in enumerate(t['items'])}
    for q, it in pairs:
        get_img(index[id(it)], it, os.path.join(out, f's{q["n"]:03d}.png'))
        q['sol'] = True
        typ0 = q.get('type_orig', q['type'])
        k = to_key(typ0, it['answer'])
        if k is None:
            bad.append(q['n']); q.pop('ans', None); q.pop('rng', None); continue
        typ, ans, rng = k
        if typ != typ0:                        # question mislabelled in the PDF (e.g. options but marked NAT)
            q['type_orig'] = typ0; q['type'] = typ
            q['neg'] = 0 if typ == 'NAT' else (q['neg'] or round(q['pos'] / 3, 2) if typ == 'MCQ' else 0)
        q['ans'] = ans
        if rng:
            q['rng'] = rng
        else:
            q.pop('rng', None)
    meta['has_key'] = all('ans' in x for x in meta['questions'])
    meta['has_solutions'] = True
    meta['solution_source'] = t.get('source', '')
    meta['computed_marks'] = sum(x['pos'] for x in meta['questions'])
    with open(mpath, 'w') as f:
        json.dump(meta, f)
    log(f'  OK {meta["title"][:80]}  ({len(pairs)} Q)' + (f'  - no usable answer for Q {bad}' if bad else ''))
    return (series, meta['id'])


class PdfImages:
    """renders solution boxes out of a PDF, one page at a time"""
    def __init__(self, pdf):
        self.pdf, self.pn, self.im = pdf, None, None

    def crop(self, item):
        pn = item['page']
        if pn != self.pn:
            self.pn, self.im = pn, self.pdf.pages[pn].to_image(resolution=RES).original.convert('RGB')
        im, s = self.im, RES / 72.0
        x0, y0, x1, y1 = item['bbox']
        return im.crop((max(0, int(x0 * s) - 2), max(0, int(y0 * s) - 2), min(im.width, int(x1 * s) + 3), min(im.height, int(y1 * s) + 3)))


def import_pdf(path, series, metas, log):
    import pdfplumber
    tests = parse_pdf(path)
    if not tests:
        log(f'  {os.path.basename(path)}: no solutions found (is this a solution PDF?)'); return []
    done = []
    with pdfplumber.open(path) as pdf:
        pi = PdfImages(pdf)
        for t in tests:
            t['source'] = os.path.basename(path)
            r = apply_test(t, series, metas, log, lambda i, it, dest: save_png(pi.crop(it), dest))
            if r: done.append(r)
    return done


def import_pack(folder, series, metas, log):
    """a .solpack folder = pack.json + 001.png, 002.png ... (made by --make-packs)"""
    import shutil
    with open(os.path.join(folder, 'pack.json')) as f:
        t = json.load(f)
    t.setdefault('source', os.path.basename(folder))
    r = apply_test(t, series, metas, log, lambda i, it, dest: shutil.copyfile(os.path.join(folder, f'{i + 1:03d}.png'), dest))
    return [r] if r else []


def make_packs(pdfs, outdir, log=print):
    """turn solution PDFs into small .solpack folders (answers + solution images, no question images)"""
    import pdfplumber
    os.makedirs(outdir, exist_ok=True); n = 0
    for p in pdfs:
        tests = parse_pdf(p)
        with pdfplumber.open(p) as pdf:
            pi = PdfImages(pdf)
            for t in tests:
                name = re.sub(r'GO CLASSES( CS(/DA)?)?( TEST SERIES)? ?2026 ?\|?', '', t['title'].upper())
                name = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-') or 'test'
                d = os.path.join(outdir, name + '.solpack'); os.makedirs(d, exist_ok=True)
                for i, it in enumerate(t['items']):
                    save_png(pi.crop(it), os.path.join(d, f'{i + 1:03d}.png'))
                with open(os.path.join(d, 'pack.json'), 'w') as f:
                    json.dump(dict(title=t['title'], declared=t['declared'], source=os.path.basename(p),
                                   items=[dict(section=it['section'], answer=it['answer']) for it in t['items']]), f, indent=0)
                n += 1; log(f'  pack {name}  ({len(t["items"])} Q)')
    return n


# ------------------------------------------------------------------ re-score old attempts
def rescore(tests):
    if not tests or not os.path.exists(DB):
        return 0
    sys.path.insert(0, BASE)
    import app as A                      # reuse the portal's own scoring
    c = sqlite3.connect(DB); c.row_factory = sqlite3.Row; n = 0
    for series, tid in set(tests):
        p = os.path.join(DATA, series, tid, 'meta.json')
        with open(p) as f:
            meta = json.load(f)
        key = A.effective_key(meta, series, tid)
        for r in c.execute("SELECT id,state,elapsed FROM attempts WHERE series=? AND test_id=? AND status='submitted'", (series, tid)).fetchall():
            res = A.evaluate(meta, key, json.loads(r['state']), r['elapsed'])
            c.execute('UPDATE attempts SET result=? WHERE id=?', (json.dumps({k: v for k, v in res.items() if k != 'questions'}), r['id'])); n += 1
    c.commit(); c.close()
    return n


def source_list(paths):
    """solution PDFs and .solpack folders below the given paths"""
    out = []
    for p in paths:
        if os.path.isdir(p) and p.rstrip('/\\').endswith('.solpack'):
            out.append(p)
        elif os.path.isdir(p):
            for root, dirs, files in os.walk(p):
                for d in sorted(dirs):
                    if d.endswith('.solpack'):
                        out.append(os.path.join(root, d))
                dirs[:] = sorted(d for d in dirs if not d.endswith('.solpack'))
                out += [os.path.join(root, f) for f in sorted(files) if f.lower().endswith('.pdf')]
        elif p.lower().endswith('.pdf') and os.path.exists(p):
            out.append(p)
    return out


def signature(p):
    q = os.path.join(p, 'pack.json') if os.path.isdir(p) else p
    st = os.stat(q)
    return [st.st_size, int(st.st_mtime)]


def run(paths=None, series='go', force=False, log=print):
    """import solution PDFs / packs; returns list of (series, test_id) updated"""
    srcs = source_list(paths or [SOLDIR])
    if not srcs:
        return []
    stamp = {}
    if os.path.exists(STAMP):
        with open(STAMP) as f:
            stamp = json.load(f)
    todo = [p for p in srcs if force or stamp.get(os.path.abspath(p)) != signature(p)]
    if not todo:
        return []
    metas = load_metas(series)
    if not metas:
        log(f'  no tests in data/{series}/ yet - run build_data.py first'); return []
    if any(p.lower().endswith('.pdf') for p in todo):
        try:
            import pdfplumber  # noqa
        except ImportError:
            log('  solution PDFs found but pdfplumber is missing:  pip install pdfplumber  (they are skipped for now)')
            todo = [p for p in todo if not p.lower().endswith('.pdf')]
    if not todo:
        return []
    log(f'Importing solutions from {len(todo)} file(s)...')
    t0 = time.time(); updated = []
    for p in todo:
        log(f'- {os.path.basename(p.rstrip("/"))}')
        try:
            updated += import_pack(p, series, metas, log) if os.path.isdir(p) else import_pdf(p, series, metas, log)
            stamp[os.path.abspath(p)] = signature(p)
        except Exception as e:      # keep going with the others
            log(f'  ! failed: {e}')
    os.makedirs(DATA, exist_ok=True)
    with open(STAMP, 'w') as f:
        json.dump(stamp, f, indent=0)
    n = rescore(updated)
    log(f'Solutions + answer keys attached to {len(set(updated))} test(s) in {time.time() - t0:.0f}s' + (f'; {n} earlier attempt(s) re-scored' if n else ''))
    return updated


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('paths', nargs='*', help='PDF files or folders (default: ./solutions)')
    ap.add_argument('--series', default='go')
    ap.add_argument('--all', action='store_true', help='re-import even if unchanged')
    ap.add_argument('--make-packs', metavar='OUTDIR', help='only convert the PDFs into compact .solpack folders')
    a = ap.parse_args()
    srcs = source_list(a.paths or [SOLDIR])
    if not srcs:
        print(f'Nothing found. Put the solution PDFs (or .solpack folders) in {SOLDIR}'); return
    if a.make_packs:
        print(make_packs([p for p in srcs if p.lower().endswith('.pdf')], a.make_packs), 'packs written'); return
    run(a.paths or None, a.series, a.all)


if __name__ == '__main__':
    main()
