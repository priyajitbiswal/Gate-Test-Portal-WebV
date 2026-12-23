#!/usr/bin/env python3
"""
GATE test portal - run:  python app.py      then open http://127.0.0.1:5000
Needs:  pip install flask
(first run  python build_data.py --go <questions.pdf> [--me <other.pdf>]  to create the tests)
"""
import json, os, re, sqlite3, time, glob
from flask import Flask, jsonify, request, send_from_directory, abort, g

BASE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(BASE, 'data')
KEYS = os.path.join(DATA, 'keys')
DB = os.path.join(BASE, 'portal.db')
os.makedirs(KEYS, exist_ok=True)
app = Flask(__name__, static_folder=os.path.join(BASE, 'static'), static_url_path='/static')
SAFE = re.compile(r'^[A-Za-z0-9_.-]+$')

# ----------------------------------------------------------------- db
def db():
    if 'db' not in g:
        g.db = sqlite3.connect(DB)
        g.db.row_factory = sqlite3.Row
    return g.db

@app.teardown_appcontext
def close_db(_):
    d = g.pop('db', None)
    if d: d.close()

def init_db():
    c = sqlite3.connect(DB)
    c.execute('''CREATE TABLE IF NOT EXISTS attempts(
        id INTEGER PRIMARY KEY AUTOINCREMENT, series TEXT, test_id TEXT, title TEXT,
        started_at REAL, submitted_at REAL, status TEXT, elapsed REAL DEFAULT 0,
        state TEXT, result TEXT)''')
    c.commit(); c.close()

# ----------------------------------------------------------------- tests / keys
SUBJECT_ALIASES = {
    'C-Programming': 'C Programming',
    'Programming And Data Structures': 'Data Structures',
    'Data Structures And Algorithms': 'Data Structures',
    'CO And Architecture': 'Computer Organization and Architecture',
    'Co And Architecture': 'Computer Organization and Architecture',
    'Computer Organization And Architecture': 'Computer Organization and Architecture',
    'Database': 'Database Management System',
    'Databases': 'Database Management System',
    'Operating Systems': 'Operating System',
    'Theory Of Computation': 'Theory of Computation',
    # Non-subject categories (already covered by `group` / "All types")
    'Advance Level': '',
    'All India Mock Tests (AIMT)': '',
    'Basic Level': '',
    'Complete GATE Syllabus': '',
    'Demo': '',
    'GATE PYQ': '',
    'Mixed Subjects': '',
    'Mock': '',
    'Mock GATE': '',
    'Mock Level': '',
}
def norm_subject(s): return SUBJECT_ALIASES.get(s, s)

GROUP_ALIASES = {
    'Full Length (65Q)': 'Mock Tests',
    'Full Syllabus': 'Mock Tests',
    'Multi Subject': 'Subject Wise',
    'Multi Subject (Round 2)': 'Subject Wise',
    'Subject Wise (Round 1)': 'Subject Wise',
}
def norm_group(m, raw_subject=None):
    if (raw_subject if raw_subject is not None else m.get('subject')) == 'Demo':
        return 'Demo'
    return GROUP_ALIASES.get(m.get('group', ''), m.get('group', ''))

_meta_cache = {}
def load_meta(series, tid):
    if not (SAFE.match(series) and SAFE.match(tid)): abort(404)
    p = os.path.join(DATA, series, tid, 'meta.json')
    if not os.path.exists(p): abort(404)
    m = os.path.getmtime(p)
    c = _meta_cache.get(p)
    if not c or c[0] != m:
        with open(p, encoding='utf-8') as f:
            meta = json.load(f)
            raw_sub = meta.get('subject', '')
            meta['group'] = norm_group(meta, raw_sub)
            meta['subject'] = norm_subject(raw_sub)
            for q in meta.get('questions', []):
                if q.get('type') == 'MCQ' and isinstance(q.get('ans'), list) and len(q['ans']) > 1:
                    q['type'] = 'MSQ'
                if q.get('type') in ('MSQ', 'NAT'):
                    q['neg'] = 0.0
            _meta_cache[p] = (m, meta)
    return _meta_cache[p][1]

def key_path(series, tid): return os.path.join(KEYS, f'{series}__{tid}.json')

def load_custom_key(series, tid):
    p = key_path(series, tid)
    if os.path.exists(p):
        with open(p, encoding='utf-8') as f: return json.load(f)
    return {}

def parse_answer(typ, raw):
    """raw text -> (ans, rng)  (None if unparsable)"""
    raw = raw.strip()
    if not raw: return None
    if typ == 'NAT':
        m = re.match(r'^(-?\d+(?:\.\d+)?)\s*(?:to|~|–|-)\s*(-?\d+(?:\.\d+)?)$', raw)
        if m:
            lo, hi = sorted((float(m.group(1)), float(m.group(2)))); return lo, [lo, hi]
        try:
            v = float(raw); return v, [v, v]
        except ValueError:
            return None
    letters = sorted(set(re.findall(r'[A-D]', raw.upper())))
    if not letters: return None
    if typ == 'MCQ' and len(letters) != 1: return None
    return letters, None

def effective_key(meta, series, tid):
    """question n -> {'ans':..., 'rng':...} from meta, overridden by custom key"""
    key = {}
    for q in meta['questions']:
        if 'ans' in q:
            key[q['n']] = {'ans': q['ans'], 'rng': q.get('rng')}
    for n, v in load_custom_key(series, tid).items():
        key[int(n)] = v
    return key

def parse_key_text(meta, text):
    types = {q['n']: q['type'] for q in meta['questions']}
    out, bad = {}, []
    for line in re.split(r'[\r\n|]+', text):
        line = line.strip()
        if not line: continue
        m = re.match(r'^(?:Q\.?\s*)?(\d+)\s*[:.)=\-\s]\s*(.+)$', line, re.I)
        if not m: bad.append(line); continue
        n = int(m.group(1))
        if n not in types: bad.append(line); continue
        r = parse_answer(types[n], m.group(2))
        if r is None: bad.append(line); continue
        out[n] = {'ans': r[0], 'rng': r[1]}
    return out, bad

# ----------------------------------------------------------------- scoring
def is_answered(a):
    if a is None: return False
    if isinstance(a, list): return len(a) > 0
    return str(a).strip() != ''

def evaluate(meta, key, state, elapsed):
    qs, per = meta['questions'], []
    tot = corr = wrong = skip = nokey = 0
    sections = {}
    for q in qs:
        n = q['n']; st = state.get('qs', {}).get(str(n), {})
        a = st.get('a'); k = key.get(n)
        sec = sections.setdefault(q['section'], dict(score=0, max=0, correct=0, wrong=0, skipped=0, attempted=0))
        sec['max'] += q['pos']
        item = dict(n=n, label=q['label'], section=q['section'], type=q['type'], pos=q['pos'], neg=q['neg'],
                    user=a, time=round(st.get('t', 0)), marked=bool(st.get('m')), has_sol=bool(q.get('sol')))
        if k: item['key'] = k['ans'] if q['type'] != 'NAT' else (k['rng'] if k.get('rng') and k['rng'][0] != k['rng'][1] else k['ans'])
        if not is_answered(a):
            item.update(status='skipped', marks=0); skip += 1; sec['skipped'] += 1
        elif not k:
            item.update(status='nokey', marks=0); nokey += 1; sec['attempted'] += 1
        else:
            sec['attempted'] += 1
            if q['type'] == 'NAT':
                try:
                    v = float(a); lo, hi = k['rng'] if k.get('rng') else (float(k['ans']),) * 2
                    ok = lo - 1e-6 <= v <= hi + 1e-6
                except (ValueError, TypeError): ok = False
            else:
                ok = sorted(a if isinstance(a, list) else [a]) == sorted(k['ans'])
            if ok: item.update(status='correct', marks=q['pos']); corr += 1; sec['correct'] += 1
            else: item.update(status='wrong', marks=-q['neg']); wrong += 1; sec['wrong'] += 1
        sec['score'] += item['marks']; tot += item['marks']
        per.append(item)
    att = corr + wrong
    return dict(score=round(tot, 2), max=meta['computed_marks'] if 'computed_marks' in meta else meta['max_marks'],
                correct=corr, wrong=wrong, skipped=skip, nokey=nokey, total=len(qs),
                attempted=att + nokey, accuracy=round(100 * corr / att, 1) if att else 0,
                key_complete=(nokey == 0 and all(q['n'] in key for q in qs)),
                keyed=sum(1 for q in qs if q['n'] in key), elapsed=round(elapsed),
                sections={s: {**v, 'score': round(v['score'], 2)} for s, v in sections.items()}, questions=per)

# ----------------------------------------------------------------- routes
@app.route('/')
def index(): return send_from_directory(app.static_folder, 'index.html')

@app.route('/img/<series>/<tid>/<fn>')
def img(series, tid, fn):
    if not (SAFE.match(series) and SAFE.match(tid) and SAFE.match(fn)): abort(404)
    r = send_from_directory(os.path.join(DATA, series, tid), fn)
    r.headers['Cache-Control'] = 'public, max-age=86400'
    return r

@app.route('/api/tests')
def api_tests():
    rows = db().execute("SELECT series,test_id,SUM(CASE WHEN status='submitted' THEN 1 ELSE 0 END) n,"
                        "MAX(CASE WHEN status='submitted' THEN json_extract(result,'$.score') END) best,"
                        "MAX(CASE WHEN status='submitted' THEN json_extract(result,'$.max') END) mx,"
                        "MAX(CASE WHEN status='in_progress' THEN id END) live FROM attempts GROUP BY series,test_id").fetchall()
    stats = {}
    for r in rows:
        stats[(r['series'], r['test_id'])] = dict(attempts=r['n'] or 0, best=r['best'], max=r['mx'], live=r['live'])
    out = []
    natural = lambda p: [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', p)]   # TEST 2 before TEST 10
    for p in sorted(glob.glob(os.path.join(DATA, '*', '*', 'meta.json')), key=natural):
        with open(p, encoding='utf-8') as f: m = json.load(f)
        ck = os.path.exists(key_path(m['series'], m['id']))
        st = stats.get((m['series'], m['id']), {})
        has_key = m['has_key'] or (ck and len(effective_key(m, m['series'], m['id'])) == m['total_q'])
        out.append(dict(series=m['series'], id=m['id'], title=m['title'], group=norm_group(m), subject=norm_subject(m['subject']),
                        duration=m['duration'], max_marks=m['max_marks'], total_q=m['total_q'],
                        has_key=has_key, has_solutions=m['has_solutions'],
                        attempts=st.get('attempts', 0), best=st.get('best'), best_max=st.get('max'), live=st.get('live')))
    return jsonify(out)

@app.route('/api/test/<series>/<tid>')
def api_test(series, tid):
    m = load_meta(series, tid)
    key = effective_key(m, series, tid)
    qs = [{k: v for k, v in q.items() if k not in ('ans', 'rng')} for q in m['questions']]
    r = db().execute("SELECT id,submitted_at,result FROM attempts WHERE series=? AND test_id=? AND status='submitted' ORDER BY id DESC", (series, tid)).fetchall()
    live = db().execute("SELECT id FROM attempts WHERE series=? AND test_id=? AND status='in_progress' ORDER BY id DESC LIMIT 1", (series, tid)).fetchone()
    return jsonify({**{k: v for k, v in m.items() if k != 'questions'}, 'questions': qs,
                    'keyed': len(key), 'has_key': len(key) == len(qs), 'live': live['id'] if live else None,
                    'past': [dict(id=x['id'], at=x['submitted_at'], score=json.loads(x['result'])['score'], max=json.loads(x['result'])['max']) for x in r]})

def attempt_row(aid):
    r = db().execute('SELECT * FROM attempts WHERE id=?', (aid,)).fetchone()
    if not r: abort(404)
    return r

@app.route('/api/attempt/start', methods=['POST'])
def start():
    d = request.get_json(force=True); s, t = d['series'], d['test']
    m = load_meta(s, t)
    live = db().execute("SELECT id FROM attempts WHERE series=? AND test_id=? AND status='in_progress'", (s, t)).fetchone()
    if live and not d.get('fresh'): return jsonify(id=live['id'])
    if live:
        db().execute('DELETE FROM attempts WHERE id=?', (live['id'],))
    cur = db().execute('INSERT INTO attempts(series,test_id,title,started_at,status,elapsed,state) VALUES(?,?,?,?,?,?,?)',
                       (s, t, m['title'], time.time(), 'in_progress', 0, json.dumps({'qs': {}, 'cur': 1})))
    db().commit()
    return jsonify(id=cur.lastrowid)

@app.route('/api/attempt/<int:aid>')
def get_attempt(aid):
    r = attempt_row(aid); m = load_meta(r['series'], r['test_id'])
    out = dict(id=aid, series=r['series'], test=r['test_id'], title=r['title'], status=r['status'],
               elapsed=r['elapsed'], state=json.loads(r['state'] or '{}'), started_at=r['started_at'], submitted_at=r['submitted_at'],
               meta={k: v for k, v in m.items() if k != 'questions'},
               questions=[{k: v for k, v in q.items() if k not in ('ans', 'rng')} for q in m['questions']])
    if r['status'] == 'submitted':
        key = effective_key(m, r['series'], r['test_id'])
        out['result'] = evaluate(m, key, out['state'], r['elapsed'])   # always re-evaluate: key may have changed
    return jsonify(out)

@app.route('/api/attempt/<int:aid>/save', methods=['POST'])
def save(aid):
    r = attempt_row(aid)
    if r['status'] != 'in_progress': return jsonify(ok=False)
    d = request.get_json(force=True, silent=True)
    if not isinstance(d, dict) or 'state' not in d or 'elapsed' not in d:
        return jsonify(ok=False), 400
    try:
        elapsed = float(d['elapsed'])
    except (TypeError, ValueError):
        return jsonify(ok=False), 400
    db().execute('UPDATE attempts SET state=?, elapsed=? WHERE id=?', (json.dumps(d['state']), elapsed, aid))
    db().commit(); return jsonify(ok=True)

@app.route('/api/attempt/<int:aid>/submit', methods=['POST'])
def submit(aid):
    r = attempt_row(aid)
    d = request.get_json(force=True)
    if r['status'] == 'submitted': return jsonify(id=aid)
    m = load_meta(r['series'], r['test_id'])
    res = evaluate(m, effective_key(m, r['series'], r['test_id']), d['state'], float(d['elapsed']))
    db().execute("UPDATE attempts SET state=?,elapsed=?,status='submitted',submitted_at=?,result=? WHERE id=?",
                 (json.dumps(d['state']), float(d['elapsed']), time.time(), json.dumps({k: v for k, v in res.items() if k != 'questions'}), aid))
    db().commit(); return jsonify(id=aid)

@app.route('/api/attempt/<int:aid>', methods=['DELETE'])
def delete(aid):
    db().execute('DELETE FROM attempts WHERE id=?', (aid,)); db().commit(); return jsonify(ok=True)

@app.route('/api/key/<series>/<tid>', methods=['GET', 'POST', 'DELETE'])
def key_api(series, tid):
    m = load_meta(series, tid)
    if request.method == 'POST':
        txt = (request.get_json(force=True) or {}).get('text', '')
        new, bad = parse_key_text(m, txt)
        cur = load_custom_key(series, tid)
        cur.update({str(n): v for n, v in new.items()})
        with open(key_path(series, tid), 'w', encoding='utf-8') as f: json.dump(cur, f)
        _refresh_results(series, tid, m)
        return jsonify(saved=len(new), bad=bad)
    if request.method == 'DELETE':
        if os.path.exists(key_path(series, tid)): os.remove(key_path(series, tid))
        _refresh_results(series, tid, m); return jsonify(ok=True)
    return jsonify(len(effective_key(m, series, tid)))

def _refresh_results(series, tid, m):
    key = effective_key(m, series, tid)
    for r in db().execute("SELECT id,state,elapsed FROM attempts WHERE series=? AND test_id=? AND status='submitted'", (series, tid)).fetchall():
        res = evaluate(m, key, json.loads(r['state']), r['elapsed'])
        db().execute('UPDATE attempts SET result=? WHERE id=?', (json.dumps({k: v for k, v in res.items() if k != 'questions'}), r['id']))
    db().commit()

@app.route('/api/history')
def history():
    out = []
    for r in db().execute("SELECT * FROM attempts WHERE status='submitted' ORDER BY submitted_at").fetchall():
        res = json.loads(r['result']); p = os.path.join(DATA, r['series'], r['test_id'], 'meta.json')
        group = subject = ''
        if os.path.exists(p):
            m = load_meta(r['series'], r['test_id']); group, subject = m['group'], m['subject']
        out.append(dict(id=r['id'], series=r['series'], test=r['test_id'], title=r['title'], at=r['submitted_at'],
                        group=group, subject=subject, score=res['score'], max=res['max'], correct=res['correct'], wrong=res['wrong'],
                        skipped=res['skipped'], accuracy=res['accuracy'], elapsed=res['elapsed'], key_complete=res['key_complete'],
                        pct=round(100 * res['score'] / res['max'], 1) if res['max'] else 0))
    return jsonify(out)

def import_new_solutions():
    """attach solution PDFs / packs dropped into ./solutions (only new or changed ones)"""
    try:
        import import_solutions
        import_solutions.run(log=lambda m: print(m, flush=True))
    except Exception as e:
        print('  (could not import solutions:', e, ')')

if __name__ == '__main__':
    init_db()
    import_new_solutions()
    port = int(os.environ.get('PORT', 5000))
    print(f'\n  GATE portal running ->  http://127.0.0.1:{port}\n')
    app.run(host='127.0.0.1', port=port, debug=False, threaded=True)
