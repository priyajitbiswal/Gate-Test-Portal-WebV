#!/usr/bin/env python3
"""
Import a test from an online "result report" PDF (BIJZLI Classes style: every question followed by
Your Answer / Correct Answer / Option A..D / OFFICIAL SOLUTION boxes) into the portal.

    python import_report_pdf.py "CS Test Series _ Mock GATE _ Test 1.pdf" --series bijzli --id mock-gate-test-1 \
        --title "BIJZLI Classes CS Test Series | Mock GATE | Test 1"

Creates data/<series>/<id>/  with  q001.png ... (question + options, answer hidden),
s001.png ... (correct answer) and meta.json.  Needs PyMuPDF + Pillow.
65-question tests get GATE marking: Q1-10 General Aptitude (1-5: 1 mark, 6-10: 2 marks),
Q11-35 1 mark, Q36-65 2 marks; MCQ negative 1/3, MSQ / NAT no negative.
"""
import argparse, json, os, re
import numpy as np
import pymupdf
from PIL import Image, ImageDraw, ImageFont

BASE = os.path.dirname(os.path.abspath(__file__))
ZOOM = 2.0
X0, X1 = 62, 542            # inside the answer boxes' borders (pt)
TOP, BOT = 30, 812          # usable part of each page (pt)
FONT = 'C:/Windows/Fonts/segoeuib.ttf' if os.path.exists('C:/Windows/Fonts/segoeuib.ttf') else None


def font(sz):
    try: return ImageFont.truetype(FONT, sz) if FONT else ImageFont.load_default()
    except OSError: return ImageFont.load_default()


class Doc:
    def __init__(self, path):
        self.d = pymupdf.open(path)
        self.words = []                       # (page, y0, y1, x0, text) in reading order
        self.imgs = {}                        # page -> raster figure boxes (kept in colour)
        for pi, p in enumerate(self.d):
            for w in p.get_text('words'):
                self.words.append((pi, w[1], w[3], w[0], w[4]))
            self.imgs[pi] = []                # (rect, xref) of every figure placed on the page
            for x in p.get_images(full=True):
                for rc in p.get_image_rects(x[0]):
                    if rc.width < 500: self.imgs[pi].append((rc, x[0]))
        self._raw = {}
        self.words.sort(key=lambda w: (w[0], round(w[1]), w[3]))

    def find(self, text, start=0, end=None, x0=None, nxt=None):
        for i in range(start, end or len(self.words)):
            w = self.words[i]
            if w[4] == text and (x0 is None or abs(w[3] - x0) < 3) and \
               (nxt is None or (i + 1 < len(self.words) and re.fullmatch(nxt, self.words[i + 1][4]))):
                return i
        return None

    def crop(self, a, b, x0=X0, x1=X1):
        """image of the region from (page,y) a to (page,y) b, page breaks stitched"""
        parts = []
        for pi in range(a[0], b[0] + 1):
            y0 = a[1] if pi == a[0] else TOP
            y1 = b[1] if pi == b[0] else BOT
            if y1 - y0 < 2: continue
            parts.append(self._clip(pi, pymupdf.Rect(x0, y0, x1, y1)))
        return stack([clean(p) for p in parts], gap=0)

    def _clip(self, pi, r):
        pm = self.d[pi].get_pixmap(matrix=pymupdf.Matrix(ZOOM, ZOOM), clip=r)
        im = Image.frombytes('RGB', (pm.width, pm.height), pm.samples)
        # darken the very faint text / maths (light blue in the PDF); leave raster figures alone
        mn = Image.fromarray(np.asarray(im).min(axis=2))
        dark = mn.point(lambda v: max(0, 255 - (255 - v) * 5)).convert('RGB')
        for fr, xref in self.imgs[pi]:
            ir = fr & r
            if ir.is_empty: continue
            raw = None if fr.y0 < 20 or fr.y1 > 830 else self.raw_image(xref)   # split over pages: keep render
            if raw is not None:
                # the figure's own pixels: the page may show it clipped (lazy loading) or covered (banner)
                w, h = max(1, round(fr.width * ZOOM)), max(1, round(fr.height * ZOOM))
                dark.paste(raw.resize((w, h), Image.LANCZOS), (round((fr.x0 - r.x0) * ZOOM), round((fr.y0 - r.y0) * ZOOM)))
                continue
            box = tuple(int(round(v)) for v in ((ir.x0 - r.x0) * ZOOM, (ir.y0 - r.y0) * ZOOM,
                                                  (ir.x1 - r.x0) * ZOOM, (ir.y1 - r.y0) * ZOOM))
            dark.paste(im.crop(box), box[:2])
        return dark

    def raw_image(self, xref):
        if xref not in self._raw:
            try:
                pix = pymupdf.Pixmap(self.d, xref)
                sm = self.d.xref_get_key(xref, 'SMask')
                if sm[0] == 'xref':
                    pix = pymupdf.Pixmap(pix, pymupdf.Pixmap(self.d, int(sm[1].split()[0])))
                if pix.colorspace and pix.colorspace.n not in (1, 3) or (pix.n - pix.alpha) == 4:
                    pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
                mode = {1: 'L', 2: 'LA', 3: 'RGB', 4: 'RGBA'}[pix.n]
                img = Image.frombytes(mode, (pix.width, pix.height), pix.samples).convert('RGBA')
                bg = Image.new('RGBA', img.size, 'white'); bg.alpha_composite(img)
                self._raw[xref] = bg.convert('RGB')
            except Exception:
                self._raw[xref] = None
        return self._raw[xref]


def clean(im):
    """remove box borders / rules (rows mostly non-white) and trim white space"""

    a = np.asarray(im.convert('L'))
    a2 = np.array(im)
    nw = a < 235
    def longest_run(row):
        d = np.diff(np.concatenate(([0], row.astype(np.int8), [0])))
        st, en = np.where(d == 1)[0], np.where(d == -1)[0]
        return (en - st).max() if len(st) else 0
    for y in [y for y in range(a.shape[0]) if nw[y].mean() > 0.5 and longest_run(nw[y]) > 0.5 * a.shape[1]]:
        a2[max(0, y - 1):y + 2] = 255
    im = Image.fromarray(a2)
    a = np.asarray(im.convert('L'))
    rows = np.where((a < 200).any(axis=1))[0]
    cols = np.where((a < 200).any(axis=0))[0]
    if not len(rows): return None
    return im.crop((0, max(0, rows[0] - 4), im.width, min(im.height, rows[-1] + 5)))


def stack(ims, gap=14, pad=0):
    ims = [i for i in ims if i is not None]
    if not ims: return None
    w = max(i.width for i in ims) + 2 * pad
    h = sum(i.height for i in ims) + gap * (len(ims) - 1) + 2 * pad
    out = Image.new('RGB', (w, h), 'white'); y = pad
    for i in ims:
        out.paste(i, (pad, y)); y += i.height + gap
    return out


def label(text, w=200, color=(30, 40, 90), size=26):
    im = Image.new('RGB', (w, size + 12), 'white')
    ImageDraw.Draw(im).text((4, 2), text, fill=color, font=font(size))
    return im


def marks(n, total):
    if total != 65: return 'Technical', n, (1.0 if n <= total // 2 else 2.0)
    if n <= 10: return 'General Aptitude', n, (1.0 if n <= 5 else 2.0)
    return 'Technical', n - 10, (1.0 if n <= 35 else 2.0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pdf'); ap.add_argument('--series', default='bijzli'); ap.add_argument('--id', required=True)
    ap.add_argument('--title', required=True); ap.add_argument('--group', default='Mock Tests')
    ap.add_argument('--subject', default='Mock GATE'); ap.add_argument('--duration', type=int, default=180)
    ap.add_argument('--types', default='', help='overrides, e.g. "20=MSQ,36=MCQ"')
    a = ap.parse_args()
    over = dict(x.split('=') for x in a.types.split(',') if x)

    D = Doc(a.pdf); W = D.words
    heads = []
    n = 1
    while True:
        i = D.find(f'Q{n}', nxt=r'\|')
        if i is None: break
        heads.append(i); n += 1
    total = len(heads)
    out = os.path.join(BASE, 'data', a.series, a.id); os.makedirs(out, exist_ok=True)
    qs = []
    for k, hi in enumerate(heads):
        n = k + 1; end = heads[k + 1] if k + 1 < total else len(W)
        h = W[hi]
        ya = D.find('Your', hi, end, nxt='Answer')
        ca = D.find('Correct', ya, end, nxt='Answer')
        acc = D.find('Accepted', ca, end, nxt='Answer')
        off = D.find('OFFICIAL', ca, end)
        opts = []
        j = ca
        while True:
            j = D.find('Option', j + 1, off, x0=65, nxt=r'[A-F]')
            if j is None: break
            opts.append((W[j + 1][4], j))
        # ---- answer
        ans_txt = ''
        ai = D.find('Answer:', off, end)
        if ai is not None:
            a0 = W[ai]   # same line, right of "Answer:" (a letter may sort just before it)
            ws = [w[4] for w in sorted(W[off:end], key=lambda w: w[3])
                  if w[0] == a0[0] and abs(w[1] - a0[1]) < 3 and w[3] > a0[3]]
            ans_txt = ' '.join(ws)
        letters = re.findall(r'\b([A-F])\b', ans_txt)
        nat_val = None
        if acc is not None:
            nxt = W[acc + 2]   # whole line, e.g. "1.098 : 1.099"
            nat_val = ' '.join(w[4] for w in W[acc + 2:end] if w[0] == nxt[0] and abs(w[1] - nxt[1]) < 3)
        # an "accepted answer" made of option letters (e.g. "a;b;c:d") is a choice question with its options in the text
        let_val = re.fullmatch(r'[A-Fa-f](?:\s*[;,:]\s*[A-Fa-f])*', nat_val or '')
        if acc is not None and not let_val:
            typ = 'NAT'
        else:
            if acc is not None: letters = letters or re.findall(r'[A-F]', nat_val.upper())
            body = ' '.join(w[4] for w in W[hi:ya]).lower()
            typ = 'MSQ' if len(letters) > 1 or 'is/are' in body or 'select all' in body or 'select it' in body else 'MCQ'
        typ = over.get(str(n), typ)
        # ---- question image
        body = D.crop((h[0], h[2] + 5), (W[ya][0], W[ya][1] - 11), x0=56, x1=548)
        parts = [body]
        # options written in the question text: the boxes only say "Option A" (label found twice per box)
        placeholder = len({L for L, _ in opts}) < len(opts)
        optimg = {}
        if opts and not placeholder:
            for q, (L, oj) in enumerate(opts):
                stop = opts[q + 1][1] if q + 1 < len(opts) else off
                c = D.crop((W[oj][0], W[oj][2] + 1), (W[stop][0], W[stop][1] - 10))
                optimg[L] = c
                parts.append(stack([label(f'({L})'), c], gap=0))
        q_im = stack(parts, gap=18, pad=10)
        q_im.save(os.path.join(out, f'q{n:03d}.png'), optimize=True)
        # ---- solution image
        if typ == 'NAT':
            v = nat_val
            m = re.fullmatch(r'(-?\d+(?:\.\d+)?)\s*(?:to|-|~|:)\s*(-?\d+(?:\.\d+)?)', v or '')
            if m: lo, hi_ = sorted(map(float, m.groups())); ans, rng = lo, [lo, hi_]
            else: ans = float(v); rng = [ans, ans]
            s_parts = [label(f'Correct answer:  {v}', w=900, color=(20, 120, 60), size=30)]
        else:
            ans, rng = sorted(set(letters)), None
            s_parts = [label('Correct answer:  ' + ', '.join(ans), w=900, color=(20, 120, 60), size=30) if ans else
                       label('Answer key not published in the source PDF - add it on the result page.', w=980, color=(170, 90, 20), size=24)]
            for L in ans:
                if L in optimg: s_parts.append(stack([label(f'({L})'), optimg[L]], gap=0))
        s_parts.append(label('Official solution: answer key only (no worked explanation in the source PDF).',
                             w=980, color=(120, 120, 120), size=20))
        stack(s_parts, gap=12, pad=10).save(os.path.join(out, f's{n:03d}.png'), optimize=True)
        sec, lab, pos = marks(n, total)
        neg = round(pos / 3, 2) if typ == 'MCQ' else 0.0
        q = dict(n=n, label=lab, section=sec, type=typ, pos=pos, neg=neg, ans=ans, sol=True)
        if rng: q['rng'] = rng
        if not ans and ans != 0: del q['ans']      # no key in the source: leave unkeyed, never an empty key
        qs.append(q)
        print(f'Q{n:2d} {typ} {ans}  options={len(opts)}{" (in text)" if placeholder and opts else ""}')
    mx = sum(q['pos'] for q in qs)
    meta = dict(series=a.series, id=a.id, title=a.title, group=a.group, subject=a.subject, duration=a.duration,
                max_marks=mx, total_q=total, has_key=all('ans' in q for q in qs), has_solutions=True, computed_marks=mx,
                solution_source=os.path.basename(a.pdf), questions=qs)
    with open(os.path.join(out, 'meta.json'), 'w') as f: json.dump(meta, f, indent=1)
    print(f'{total} questions, {mx} marks -> {out}')


if __name__ == '__main__':
    main()
