/* GATE Practice Portal - single page app (no external dependencies) */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad3 = n => String(n).padStart(3, '0');
const SERIES = { go: 'GO Classes', me: 'Made Easy', zeal: 'Zeal', pw: 'PW', bijzli: 'GO 2027 Mock Tests' };
const api = async (url, opt) => {
  const r = await fetch(url, opt && opt.body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, ...opt, body: JSON.stringify(opt.body) } : opt);
  if (!r.ok) throw new Error(url + ' -> ' + r.status);
  return r.json();
};
const fmtT = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' : '') + String(m).padStart(h ? 2 : 1, '0') + ':' + String(x).padStart(2, '0'); };
const fmtD = t => new Date(t * 1000).toLocaleString([], { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const shortTitle = t => {
  const z = t.match(/^TEST ID - (\d+)\s*-?\s*\[\s*(.*?)\s*\]/);   // Zeal: "TEST ID - 1 [DM TEST - 1] - 2026"
  if (z) return `${z[2].replace(/[\s-]*2026$/, '')} · #${z[1]}`;
  const p = t.split('|').map(x => x.trim()); return p[0].includes('GO CLASSES') && p.length > 1 ? p.slice(1).join(' · ') : t;
};
const num = x => (Math.round(x * 100) / 100).toString();
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); }
function modal(html) { const m = $('#modal'); m.innerHTML = `<div class="mbox">${html}</div>`; m.classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); $('#modal').innerHTML = ''; }
function navbar(active) {
  return `<div class="nav"><div class="in"><span class="logo"><span class="mk">✳</span>GATE Practice</span>
  <a class="tab ${active === 'home' ? 'on' : ''}" href="#/">Tests</a>
  <a class="tab ${active === 'hist' ? 'on' : ''}" href="#/history">My Progress</a><span class="sp"></span>
  <button class="themesw" id="themesw" title="Light / dark theme" aria-label="Switch between light and dark theme"><span class="sun">☀</span><span class="moon">☾</span></button></div></div>`;
}
function setTheme(t) { document.documentElement.dataset.theme = t; try { localStorage.theme = t; } catch (e) { } }
document.addEventListener('click', e => { if (e.target.closest('#themesw')) setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); });
// same subject -> same pastel colour in every series
const tone = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 6; };
const pad2 = n => String(n).padStart(2, '0');

/* ------------------------------------------------------------ router */
let R = null;                       // running attempt
let routeSeq = 0;                   // a page whose data arrives after the user moved on must not draw
window.addEventListener('hashchange', route);
window.addEventListener('load', route);
async function route() {
  routeSeq++;
  if (R) { await stopRunner(true); }
  closeModal();
  const h = location.hash.replace(/^#\/?/, '').split('/');
  try {
    if (!h[0]) await pageHome();
    else if (h[0] === 'history') await pageHistory();
    else if (h[0] === 'test') await pageIntro(h[1], h[2]);
    else if (h[0] === 'attempt') await pageRunner(+h[1]);
    else if (h[0] === 'result') await pageResult(+h[1]);
    else await pageHome();
  } catch (e) { $('#app').innerHTML = navbar() + `<div class="wrap"><div class="card"><h3>Something went wrong</h3><p>${esc(e.message)}</p><a href="#/">Back</a></div></div>`; console.error(e); }
  window.scrollTo(0, 0);
}

/* ------------------------------------------------------------ home */
const HF = { q: '', series: 'all', group: 'all', subject: 'all', status: 'all' };
async function pageHome() {
  const seq = routeSeq;
  const tests = await api('/api/tests');
  if (seq !== routeSeq) return;
  const app = $('#app');
  if (!tests.length) {
    app.innerHTML = navbar('home') + `<div class="wrap"><div class="card"><h1>No tests yet</h1>
    <p>Create them from your PDFs first (one time):</p>
    <pre>python build_data.py --go go26_testseries_question.pdf --me me26_testseries_sol.pdf</pre>
    <p>then refresh this page.</p></div></div>`; return;
  }
  const groupOrder = ['Mock Tests', 'Subject Wise', 'Topic Wise', 'Previous Year Papers', 'Demo'];
  const groups = [...new Set(tests.map(t => t.group))].sort((a, b) => (groupOrder.indexOf(a) + 1 || 99) - (groupOrder.indexOf(b) + 1 || 99));
  const draw = () => {
    const subjects = [...new Set(tests.filter(t => (HF.series === 'all' || t.series === HF.series) && (HF.group === 'all' || t.group === HF.group)).map(t => t.subject).filter(Boolean))].sort();
    if (HF.subject !== 'all' && !subjects.includes(HF.subject)) HF.subject = 'all';
    const f = tests.filter(t =>
      (HF.series === 'all' || t.series === HF.series) && (HF.group === 'all' || t.group === HF.group) &&
      (HF.subject === 'all' || t.subject === HF.subject) &&
      (HF.status === 'all' || (HF.status === 'new' && !t.attempts && !t.live) || (HF.status === 'done' && t.attempts) || (HF.status === 'live' && t.live)) &&
      (!HF.q || (t.title + ' ' + (t.subject || '')).toLowerCase().includes(HF.q.toLowerCase())));
    const byG = {}; f.forEach(t => (byG[t.group + ' — ' + (SERIES[t.series] || t.series)] ||= []).push(t));
    const done = tests.filter(t => t.attempts).length;
    $('#list').innerHTML = (Object.keys(byG).length ? Object.entries(byG).map(([g, arr]) => `<h2>${esc(g)} <span class="sub">(${arr.length})</span></h2>
      <div class="grid">${arr.map(card).join('')}</div>`).join('') : '<p class="sub">No tests match these filters.</p>');
    $('#cnt').textContent = `${f.length} of ${tests.length} tests shown · ${done} attempted`;
    $('#fsub').innerHTML = '<option value="all">All subjects</option>' + subjects.map(s => `<option ${s === HF.subject ? 'selected' : ''}>${esc(s)}</option>`).join('');
  };
  const card = (t, i) => `<div class="card tcard tone-${tone(t.subject || t.group)}">
      <div class="thead"><span class="idx">[${pad2(i + 1)}]</span><span class="tags">${t.live ? '<span class="badge live">in progress</span>' : ''}<span class="badge">${esc(SERIES[t.series] || t.series)}</span><span class="badge ${t.has_key ? 'ok' : 'no'}">${t.has_key ? 'key ✓' : 'no key'}</span></span></div>
      <div class="t">${esc(shortTitle(t.title))}</div>
      <div class="meta"><span>${t.duration} min</span><span>${t.total_q} Q</span><span>${num(t.max_marks)} marks</span>${t.has_solutions ? '<span>solutions</span>' : ''}</div>
      <div class="foot"><span class="best">${t.attempts ? `best ${num(t.best)}/${num(t.best_max)} <span class="sub">· ${t.attempts}×</span>` : '<span class="sub">not attempted</span>'}</span>
      <a class="btn pill" href="#/test/${t.series}/${t.id}">${t.live ? 'Resume' : t.attempts ? 'Retake' : 'Start'} →</a></div></div>`;
  app.innerHTML = navbar('home') + `<div class="wrap"><h1>Test Series</h1><div class="sub" id="cnt"></div>
    <div class="filters">
      <input id="fq" placeholder="Search tests…" value="${esc(HF.q)}">
      <select id="fser"><option value="all">All series</option>${[...new Set(tests.map(t => t.series))].map(s => `<option value="${s}" ${HF.series === s ? 'selected' : ''}>${esc(SERIES[s] || s)}</option>`).join('')}</select>
      <select id="fgrp"><option value="all">All types</option>${groups.map(g => `<option ${HF.group === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>
      <select id="fsub"></select>
      <select id="fst"><option value="all">Any status</option><option value="new" ${HF.status === 'new' ? 'selected' : ''}>Not attempted</option><option value="done" ${HF.status === 'done' ? 'selected' : ''}>Attempted</option><option value="live" ${HF.status === 'live' ? 'selected' : ''}>In progress</option></select>
    </div><div id="list"></div></div>`;
  draw();
  $('#fq').oninput = e => { HF.q = e.target.value; draw(); };
  $('#fser').onchange = e => { HF.series = e.target.value; draw(); };
  $('#fgrp').onchange = e => { HF.group = e.target.value; draw(); };
  $('#fsub').onchange = e => { HF.subject = e.target.value; draw(); };
  $('#fst').onchange = e => { HF.status = e.target.value; draw(); };
}

/* ------------------------------------------------------------ intro */
async function pageIntro(series, tid) {
  const seq = routeSeq;
  const t = await api(`/api/test/${series}/${tid}`);
  if (seq !== routeSeq) return;
  const secs = {}; t.questions.forEach(q => { (secs[q.section] ||= { n: 0, m: 0 }); secs[q.section].n++; secs[q.section].m += q.pos; });
  const negs = [...new Set(t.questions.filter(q => q.type === 'MCQ').map(q => q.neg))];
  $('#app').innerHTML = navbar('home') + `<div class="wrap"><a class="back" href="#/">← All tests</a><h1>${esc(shortTitle(t.title))}</h1>
  <div class="sub">${[SERIES[t.series] || t.series, t.group, t.subject].filter(Boolean).map(esc).join(' · ')}</div>
  <div class="stats"><div class="stat"><div class="v">${t.duration}</div><div class="l">Minutes</div></div>
  <div class="stat"><div class="v">${t.total_q}</div><div class="l">Questions</div></div>
  <div class="stat"><div class="v">${num(t.computed_marks ?? t.max_marks)}</div><div class="l">Total marks</div></div>
  <div class="stat"><div class="v">${t.has_key ? '✓' : t.keyed + '/' + t.total_q}</div><div class="l">Answer key</div></div></div>
  <div class="two"><div class="card"><h3>Instructions</h3><ul class="clean">
   <li>Sections: ${Object.entries(secs).map(([s, v]) => `<b>${esc(s)}</b> (${v.n} Q, ${num(v.m)} marks)`).join(' · ')}</li>
   <li><b>MCQ</b>: one correct option; wrong answer costs ${negs.map(x => '−' + x).join(' / ') || '0'} marks.</li>
   <li><b>MSQ</b>: one or more correct options; you get marks only if you select <i>exactly</i> the correct set (no partial marking).</li>
   <li><b>NAT</b>: type the numerical answer (use the keypad or keyboard). No negative marking.</li>
   <li>Your progress is saved automatically — closing the browser pauses the timer and you can resume later.</li>
   <li>Shortcuts: <b>A–D</b> select option, <b>M</b> mark for review, <b>←/→</b> previous/next.</li></ul>
   ${t.has_key ? '' : `<div class="banner"><b>No complete answer key for this test.</b> You can still attempt it. Afterwards paste the answer key on the result page and your score is calculated instantly.</div>`}
   <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap">
    ${t.live ? `<button class="btn pri" id="resume">Resume attempt →</button><button class="btn" id="fresh">Discard it &amp; start fresh</button>` : `<button class="btn pri" id="go">Start test →</button>`}</div></div>
   <div class="card"><h3>Previous attempts</h3>${t.past.length ? `<table>${t.past.map(p => `<tr><td>${fmtD(p.at)}</td><td><b>${num(p.score)}</b>/${num(p.max)}</td><td><a href="#/result/${p.id}">view</a></td></tr>`).join('')}</table>` : '<span class="sub">None yet.</span>'}</div></div></div>`;
  const start = async fresh => { const r = await api('/api/attempt/start', { body: { series, test: tid, fresh } }); location.hash = '#/attempt/' + r.id; };
  if ($('#go')) $('#go').onclick = () => start(false);
  if ($('#resume')) $('#resume').onclick = () => start(false);
  if ($('#fresh')) $('#fresh').onclick = () => { if (confirm('Discard the in-progress attempt?')) start(true); };
}

/* ------------------------------------------------------------ runner */
async function pageRunner(id) {
  const seq = routeSeq;
  const a = await api('/api/attempt/' + id);
  if (seq !== routeSeq) return;
  if (a.status === 'submitted') { location.hash = '#/result/' + id; return; }
  R = { id, a, qs: a.questions, state: a.state || { qs: {}, cur: 1 }, elapsed: a.elapsed || 0, total: a.meta.duration * 60, cur: 1, last: Date.now(), dirty: false, zoom: +(localStorage.zoom || 100), done: false };
  R.state.qs ||= {}; R.cur = Math.min(Math.max(1, R.state.cur || 1), R.qs.length);
  const secs = [...new Set(R.qs.map(q => q.section))];
  $('#app').innerHTML = `<div class="runner">
   <div class="rtop"><div class="ti" title="${esc(a.title)}">${esc(shortTitle(a.title))}</div>
     <div class="secs">${secs.map(s => `<button class="sectab" data-sec="${esc(s)}">${esc(s)}</button>`).join('')}</div>
     <button class="btn sm calcbtn" id="calc" title="Scientific calculator (Alt+C)">🧮 Calculator</button>
     <div class="timer" id="timer">--:--</div><button class="btn sm" id="exit">Save &amp; exit</button><button class="btn pri sm" id="submit">Submit Test</button></div>
   <div class="rbody"><div class="qpane">
     <div class="qhead"><span class="qn" id="qn"></span><span class="pill" id="qt"></span><span class="pill g" id="qp"></span><span class="pill r" id="qneg"></span><span class="sp"></span>
       <span class="zoom"><button class="btn sm" id="zo">A−</button><button class="btn sm" id="zi">A+</button></span></div>
     <div class="qscroll" id="qscroll"><img id="qimg" alt="question"></div>
     <div class="ansbar" id="ansbar"></div>
     <div class="qnav"><button class="btn" id="prev">← Previous</button><button class="btn" id="clear">Clear response</button><span class="sp"></span>
       <button class="btn mk" id="markn">Mark for review &amp; Next</button><button class="btn pri" id="next">Save &amp; Next →</button></div></div>
   <aside class="pal"><div class="legend"><span><i class="i-nv" id="c-nv">0</i>Not visited</span><span><i class="i-na" id="c-na">0</i>Not answered</span><span><i class="i-ans" id="c-ans">0</i>Answered</span><span><i class="i-mk" id="c-mk">0</i>Marked</span></div>
   <div class="scroll" id="pal"></div></aside></div></div>`;
  $('#prev').onclick = () => go(R.cur - 1);
  $('#next').onclick = () => go(R.cur + 1);
  $('#markn').onclick = () => { const s = st(R.cur); s.m = !s.m; R.dirty = true; if (s.m) go(R.cur + 1); else show(); };
  $('#clear').onclick = () => { st(R.cur).a = null; R.dirty = true; show(); };
  $('#zi').onclick = () => zoom(10); $('#zo').onclick = () => zoom(-10);
  $$('.sectab').forEach(b => b.onclick = () => go(R.qs.find(q => q.section === b.dataset.sec).n));
  $('#submit').onclick = confirmSubmit;
  Calc.reset(); $('#calc').onclick = Calc.toggle;
  $('#exit').onclick = async () => { await stopRunner(true); location.hash = '#/'; };
  $('#timer').onclick = null;
  document.addEventListener('keydown', keys);
  window.addEventListener('beforeunload', beacon);
  R.tick = setInterval(tick, 1000); R.auto = setInterval(() => { if (R.dirty) save(); }, 8000);
  show(); tick(true);
}
const st = n => (R.state.qs[n] ||= { a: null, m: false, v: false, t: 0 });
function zoom(d) { R.zoom = Math.min(180, Math.max(60, R.zoom + d)); localStorage.zoom = R.zoom; applyZoom(); }
function applyZoom() { const i = $('#qimg'); if (i) i.style.width = R.zoom + '%'; }
function tick(first) {
  if (!R || R.done) return;
  const now = Date.now(); let dt = (now - R.last) / 1000; R.last = now;
  if (first === true) dt = 0; dt = Math.min(dt, 10);
  R.elapsed += dt; st(R.cur).t += dt;
  const left = R.total - R.elapsed, t = $('#timer');
  if (t) { t.textContent = fmtT(left); t.className = 'timer' + (left < 300 ? ' crit' : left < 600 ? ' warn' : ''); }
  if (left <= 0) { toast('Time is up — submitting…'); doSubmit(); }
}
function go(n) {
  if (n < 1) return; if (n > R.qs.length) { toast('This is the last question — use Submit Test when you are done'); show(); return; }
  R.cur = n; R.state.cur = n; R.dirty = true; show(); save();
}
function status(n) { const s = R.state.qs[n]; if (!s || !s.v) return 'nv'; const ans = isAns(s.a); return s.m ? (ans ? 'amk' : 'mk') : ans ? 'ans' : 'na'; }
const isAns = a => a != null && (Array.isArray(a) ? a.length > 0 : String(a).trim() !== '');
function show() {
  const q = R.qs[R.cur - 1], s = st(R.cur); s.v = true;
  $('#qn').textContent = `Q.${R.cur} / ${R.qs.length}`;
  $('#qt').textContent = q.type + ' · ' + q.section;
  $('#qp').textContent = '+' + num(q.pos); $('#qneg').textContent = q.neg ? '−' + num(q.neg) : 'no negative';
  const img = $('#qimg'); const src = `/img/${R.a.series}/${R.a.test}/q${pad3(R.cur)}.png`;
  if (!img.src.endsWith(src)) { img.src = src; $('#qscroll').scrollTop = 0; } applyZoom();
  $$('.sectab').forEach(b => b.classList.toggle('on', b.dataset.sec === q.section));
  $('#markn').textContent = s.m ? 'Unmark review' : 'Mark for review & Next';
  const bar = $('#ansbar');
  if (q.type === 'MCQ' || q.type === 'MSQ') {
    const cur = q.type === 'MSQ' ? (s.a || []) : s.a;
    bar.innerHTML = `<div class="opts"><span class="lbl">${q.type === 'MSQ' ? 'Select ALL correct options:' : 'Select one:'}</span>${['A', 'B', 'C', 'D'].map(o => `<button class="opt ${(q.type === 'MSQ' ? cur.includes(o) : cur === o) ? 'on' : ''}" data-o="${o}">${o}</button>`).join('')}</div>`;
    $$('.opt', bar).forEach(b => b.onclick = () => pick(b.dataset.o));
  } else {
    bar.innerHTML = `<div class="nat"><div><div class="sub" style="margin-bottom:4px">Type your numerical answer:</div><input id="natin" inputmode="decimal" autocomplete="off" value="${esc(s.a ?? '')}"></div>
      <div class="keypad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.', '−', '⌫', 'C'].map(k => `<button data-k="${k}">${k}</button>`).join('')}</div></div>`;
    const inp = $('#natin'); const setv = v => { if (/^-?\d*\.?\d*$/.test(v)) { st(R.cur).a = v === '' ? null : v; R.dirty = true; inp.value = v; paint(); } else inp.value = st(R.cur).a ?? ''; };
    inp.oninput = () => setv(inp.value);
    $$('.keypad button', bar).forEach(b => b.onclick = () => { const k = b.dataset.k, v = inp.value; setv(k === '⌫' ? v.slice(0, -1) : k === 'C' ? '' : k === '−' ? (v.startsWith('-') ? v.slice(1) : '-' + v) : v + k); inp.focus(); });
  }
  paint();
}
function pick(o) {
  const q = R.qs[R.cur - 1], s = st(R.cur);
  if (q.type === 'MSQ') { const a = new Set(s.a || []); a.has(o) ? a.delete(o) : a.add(o); s.a = [...a].sort(); } else s.a = o;
  R.dirty = true; show();
}
function paint() {
  const secs = [...new Set(R.qs.map(q => q.section))], cnt = { nv: 0, na: 0, ans: 0, mk: 0 };
  R.qs.forEach(q => { const k = status(q.n); if (k === 'nv') cnt.nv++; else if (k === 'na') cnt.na++; else if (k === 'ans') cnt.ans++; else if (k === 'mk') cnt.mk++; else { cnt.ans++; cnt.mk++; } });
  for (const k in cnt) $('#c-' + k).textContent = cnt[k];
  $('#pal').innerHTML = secs.map(s => `<h4>${esc(s)}</h4><div class="pgrid">${R.qs.filter(q => q.section === s).map(q => `<button class="pb ${status(q.n)} ${q.n === R.cur ? 'cur' : ''}" data-n="${q.n}">${q.n}</button>`).join('')}</div>`).join('');
  $$('.pb', $('#pal')).forEach(b => b.onclick = () => go(+b.dataset.n));
}
function keys(e) {
  if (R && e.altKey && e.key.toLowerCase() === 'c') { e.preventDefault(); Calc.toggle(); return; }
  if (!R || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA/.test(e.target.tagName) || !$('#modal').classList.contains('hidden')) return;
  const k = e.key.toLowerCase(), q = R.qs[R.cur - 1];
  if ('abcd'.includes(k) && k.length === 1 && q.type !== 'NAT') pick(k.toUpperCase());
  else if (k === 'arrowright' || k === 'n') go(R.cur + 1); else if (k === 'arrowleft' || k === 'p') go(R.cur - 1);
  else if (k === 'm') { const s = st(R.cur); s.m = !s.m; R.dirty = true; show(); }
}
function payload() { R.state.cur = R.cur; return { state: R.state, elapsed: R.elapsed }; }
async function save() { if (!R || R.done) return; R.dirty = false; try { await api(`/api/attempt/${R.id}/save`, { body: payload() }); } catch (e) { R.dirty = true; } }
function beacon() { if (R && !R.done) navigator.sendBeacon(`/api/attempt/${R.id}/save`, new Blob([JSON.stringify(payload())], { type: 'application/json' })); }
async function stopRunner(doSave) {
  if (!R) return; const r = R; clearInterval(r.tick); clearInterval(r.auto); Calc.reset();
  document.removeEventListener('keydown', keys); window.removeEventListener('beforeunload', beacon);
  if (doSave && !r.done) { r.dirty = false; try { await api(`/api/attempt/${r.id}/save`, { body: { state: (r.state.cur = r.cur, r.state), elapsed: r.elapsed } }); } catch (e) { } }
  R = null;
}
function confirmSubmit() {
  const secs = [...new Set(R.qs.map(q => q.section))];
  const rows = secs.map(s => { const c = { ans: 0, na: 0, nv: 0, mk: 0 }; R.qs.filter(q => q.section === s).forEach(q => { const k = status(q.n); if (k === 'ans') c.ans++; else if (k === 'amk') { c.ans++; c.mk++; } else if (k === 'mk') { c.na++; c.mk++; } else c[k]++; }); return `<tr><td>${esc(s)}</td><td>${c.ans}</td><td>${c.na}</td><td>${c.nv}</td><td>${c.mk}</td></tr>`; }).join('');
  modal(`<h3>Submit test?</h3><table><tr><th>Section</th><th>Answered</th><th>Not answered</th><th>Not visited</th><th>Marked</th></tr>${rows}</table>
   <p class="sub">Time left: <b>${fmtT(R.total - R.elapsed)}</b>. After submitting you cannot change your answers.</p>
   <div class="act"><button class="btn" id="mc">Continue test</button><button class="btn pri" id="ms">Submit now</button></div>`);
  $('#mc').onclick = closeModal; $('#ms').onclick = doSubmit;
}
async function doSubmit() {
  if (!R || R.done) return; const r = R; r.done = true; clearInterval(r.tick); clearInterval(r.auto); closeModal(); Calc.reset();
  document.removeEventListener('keydown', keys); window.removeEventListener('beforeunload', beacon);
  r.state.cur = r.cur;
  await api(`/api/attempt/${r.id}/submit`, { body: { state: r.state, elapsed: Math.min(r.elapsed, r.total) } });
  R = null; location.hash = '#/result/' + r.id;
}

/* ------------------------------------------------------------ result */
const RF = { f: 'all' };
async function pageResult(id) {
  const seq = routeSeq;
  const a = await api('/api/attempt/' + id), r = a.result;
  if (seq !== routeSeq) return;
  if (a.status !== 'submitted') { location.hash = '#/attempt/' + id; return; }
  const pct = r.max ? Math.round(1000 * r.score / r.max) / 10 : 0;
  const prov = !r.key_complete;
  $('#app').innerHTML = navbar() + `<div class="wrap"><a class="back" href="#/">← All tests</a>
   <h1>${esc(shortTitle(a.title))}</h1><div class="sub">Submitted ${fmtD(a.submitted_at)} · time used ${fmtT(r.elapsed)} of ${a.meta.duration} min</div>
   ${prov ? `<div class="banner"><b>Score is provisional — ${r.keyed}/${r.total} answers have a key.</b> Add the answer key below to get the full score (unanswered-key questions count as 0 until then).</div>` : ''}
   <div class="stats">
    <div class="stat"><div class="v">${num(r.score)}<span class="sub" style="font-size:15px"> / ${num(r.max)}</span></div><div class="l">Score (${pct}%)</div></div>
    <div class="stat"><div class="v ok">${r.correct}</div><div class="l">Correct</div></div>
    <div class="stat"><div class="v bad">${r.wrong}</div><div class="l">Wrong</div></div>
    <div class="stat"><div class="v">${r.skipped}</div><div class="l">Unattempted</div></div>
    ${r.nokey ? `<div class="stat"><div class="v warn">${r.nokey}</div><div class="l">Attempted, no key</div></div>` : ''}
    <div class="stat"><div class="v">${r.accuracy}%</div><div class="l">Accuracy</div></div></div>
   <h2>Section-wise</h2><div class="tablewrap"><table><tr><th>Section</th><th>Score</th><th>Correct</th><th>Wrong</th><th>Unattempted</th></tr>
    ${Object.entries(r.sections).map(([s, v]) => `<tr><td><b>${esc(s)}</b></td><td>${num(v.score)} / ${num(v.max)}</td><td>${v.correct}</td><td>${v.wrong}</td><td>${v.skipped}</td></tr>`).join('')}</table></div>
   <h2>Answer key</h2><details class="card" ${prov || !a.meta.has_key ? 'open' : ''}><summary>Show / edit answer key</summary><div class="sub" style="margin-top:8px">${r.keyed}/${r.total} answers loaded.${a.meta.has_key ? ' (Built into this test.)' : ''} Paste one answer per line — <code>1 A</code>, <code>2 B;C</code>, <code>3 12.5</code>, <code>4 12-13</code> (range) — numbers are question numbers in this test (1…${r.total}).</div>
    <textarea id="keytxt" placeholder="1 A&#10;2 C&#10;3 B;D&#10;4 7.5"></textarea>
    <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button class="btn pri" id="ksave">Save key &amp; re-score</button><label class="btn">Load .txt<input type="file" id="kfile" accept=".txt,.csv" hidden></label><button class="btn dng" id="kdel">Remove my custom key</button></div></details>
   <h2>Review</h2><div class="filters" id="rf">${[['all', 'All'], ['correct', 'Correct'], ['wrong', 'Wrong'], ['skipped', 'Unattempted'], ['nokey', 'No key'], ['marked', 'Marked']].map(([k, l]) => `<button class="chip ${RF.f === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}<span class="sp"></span><button class="btn sm" id="expall">${r.questions.some(q => q.has_sol) ? '💡 Show all solutions' : 'Expand all'}</button></div>
   <div class="tablewrap review"><table id="rt"></table></div>
   <div style="margin-top:20px;display:flex;gap:10px"><a class="btn pri" href="#/test/${a.series}/${a.test}">Retake</a><button class="btn dng" id="del">Delete this attempt</button></div></div>`;
  const ans = x => x == null ? '—' : Array.isArray(x) ? (x.length ? esc(x.join(', ')) : '—') : esc(x);
  const keyStr = q => q.key == null ? '—' : Array.isArray(q.key) ? (q.type === 'NAT' ? q.key.join(' to ') : q.key.join(', ')) : q.key;
  const drawRows = () => {
    const rows = r.questions.filter(q => RF.f === 'all' || RF.f === q.status || (RF.f === 'marked' && q.marked));
    $('#rt').innerHTML = `<tr><th>#</th><th>Section</th><th>Type</th><th>Your answer</th><th>Correct</th><th>Marks</th><th>Time</th><th>Result</th></tr>` +
      rows.map(q => `<tr class="row" data-n="${q.n}"><td>${q.n}${q.marked ? ' 🔖' : ''}</td><td>${esc(q.section)}</td><td>${q.type}</td><td>${ans(q.user)}</td><td>${esc(keyStr(q))}</td><td>${q.marks > 0 ? '+' : ''}${num(q.marks)}</td><td>${fmtT(q.time)}</td><td><span class="st ${q.status}">${{ correct: 'Correct', wrong: 'Wrong', skipped: 'Unattempted', nokey: 'No key' }[q.status]}</span></td></tr>`).join('') || '<tr><td colspan="8" class="sub">Nothing here.</td></tr>';
    $$('#rt .row').forEach(tr => tr.onclick = () => toggleDetail(tr));
  };
  const toggleDetail = tr => {
    const nx = tr.nextElementSibling; if (nx && nx.classList.contains('detail')) { nx.remove(); return; }
    const q = r.questions.find(x => x.n == tr.dataset.n), base = `/img/${a.series}/${a.test}/`;
    const d = document.createElement('tr'); d.className = 'detail';
    d.innerHTML = `<td colspan="8"><div class="kv"><span>Your answer: <b>${ans(q.user)}</b></span><span>Correct: <b>${esc(keyStr(q))}</b></span><span>Marks: <b>${num(q.marks)}</b></span><span>Time: <b>${fmtT(q.time)}</b></span></div>
     <img src="${base}q${pad3(q.n)}.png" alt="question ${q.n}">
     ${q.has_sol ? `<h3>Solution</h3><img src="${base}s${pad3(q.n)}.png" alt="solution ${q.n}">` : ''}
     ${q.key == null ? `<div class="filters"><span class="sub">Set correct answer for Q.${q.n}:</span><input class="qk" placeholder="${q.type === 'NAT' ? 'e.g. 12.5 or 12-13' : q.type === 'MSQ' ? 'e.g. A;C' : 'e.g. B'}" size="12"><button class="btn sm pri qkb">Save</button></div>` : ''}</td>`;
    tr.after(d);
    const b = $('.qkb', d); if (b) b.onclick = async () => { const v = $('.qk', d).value; const x = await api(`/api/key/${a.series}/${a.test}`, { body: { text: q.n + ' ' + v } }); x.saved ? (toast('Saved'), pageResult(id)) : toast('Could not read that answer'); };
  };
  drawRows();
  $('#expall').onclick = () => { const rows = $$('#rt .row'), open = rows.some(tr => !(tr.nextElementSibling && tr.nextElementSibling.classList.contains('detail')));
    rows.forEach(tr => { const isOpen = tr.nextElementSibling && tr.nextElementSibling.classList.contains('detail'); if (open !== isOpen) toggleDetail(tr); });
    $('#expall').textContent = open ? 'Collapse all' : (r.questions.some(q => q.has_sol) ? '💡 Show all solutions' : 'Expand all'); };
  $$('#rf .chip').forEach(c => c.onclick = () => { RF.f = c.dataset.f; $$('#rf .chip').forEach(x => x.classList.toggle('on', x === c)); drawRows(); });
  $('#ksave').onclick = async () => { const x = await api(`/api/key/${a.series}/${a.test}`, { body: { text: $('#keytxt').value } }); toast(`${x.saved} answers saved` + (x.bad.length ? ` · ${x.bad.length} lines ignored` : '')); pageResult(id); };
  $('#kfile').onchange = e => { const f = e.target.files[0]; if (f) f.text().then(t => $('#keytxt').value = t); };
  $('#kdel').onclick = async () => { if (confirm('Remove your custom answer key for this test?')) { await fetch(`/api/key/${a.series}/${a.test}`, { method: 'DELETE' }); pageResult(id); } };
  $('#del').onclick = async () => { if (confirm('Delete this attempt permanently?')) { await fetch('/api/attempt/' + id, { method: 'DELETE' }); location.hash = '#/history'; } };
}

/* ------------------------------------------------------------ history */
async function pageHistory() {
  const seq = routeSeq;
  const h = await api('/api/history');
  if (seq !== routeSeq) return;
  const app = $('#app');
  if (!h.length) { app.innerHTML = navbar('hist') + `<div class="wrap"><h1>My Progress</h1><div class="card">No submitted attempts yet. Take a test and your scores will show up here.</div></div>`; return; }
  const avg = h.reduce((s, x) => s + x.pct, 0) / h.length, best = Math.max(...h.map(x => x.pct)), tot = h.reduce((s, x) => s + x.elapsed, 0);
  const W = 860, H = 230, P = 36;
  const pts = h.map((x, i) => [P + (h.length === 1 ? (W - 2 * P) / 2 : i * (W - 2 * P) / (h.length - 1)), H - P - Math.max(0, x.pct) * (H - 2 * P) / 100, x]);
  const chart = `<svg class="chart" viewBox="0 0 ${W} ${H}">
    ${[0, 25, 50, 75, 100].map(v => { const y = H - P - v * (H - 2 * P) / 100; return `<line class="grid-l" x1="${P}" x2="${W - P / 2}" y1="${y}" y2="${y}"/><text class="ax" x="4" y="${y + 4}">${v}%</text>`; }).join('')}
    <polyline class="ln" points="${pts.map(p => p[0] + ',' + p[1]).join(' ')}"/>
    ${pts.map(p => `<a href="#/result/${p[2].id}"><circle class="dot" cx="${p[0]}" cy="${p[1]}" r="5"><title>${esc(shortTitle(p[2].title))}\n${num(p[2].score)}/${num(p[2].max)} (${p[2].pct}%)\n${fmtD(p[2].at)}</title></circle></a>`).join('')}</svg>`;
  const bySub = {}; h.forEach(x => (bySub[x.subject || x.group || 'Other'] ||= []).push(x.pct));
  const subs = Object.entries(bySub).map(([s, a]) => [s, a.reduce((p, c) => p + c, 0) / a.length, a.length]).sort((a, b) => a[1] - b[1]);
  app.innerHTML = navbar('hist') + `<div class="wrap"><h1>My Progress</h1>
   <div class="stats"><div class="stat"><div class="v">${h.length}</div><div class="l">Attempts</div></div><div class="stat"><div class="v">${new Set(h.map(x => x.series + x.test)).size}</div><div class="l">Different tests</div></div>
   <div class="stat"><div class="v">${avg.toFixed(1)}%</div><div class="l">Average score</div></div><div class="stat"><div class="v ok">${best}%</div><div class="l">Best score</div></div>
   <div class="stat"><div class="v">${(tot / 3600).toFixed(1)}h</div><div class="l">Time practised</div></div></div>
   <h2>Score trend <span class="sub">(click a dot to open that result)</span></h2>${chart}
   <h2>Average by subject <span class="sub">(weakest first)</span></h2><div class="card">${subs.map(([s, v, n]) => `<div style="display:grid;grid-template-columns:230px 1fr 90px;gap:10px;align-items:center;margin:7px 0"><span>${esc(s)}</span><div class="bar"><i style="width:${Math.max(0, v)}%;background:${v < 40 ? 'var(--bad)' : v < 65 ? 'var(--warn)' : 'var(--ok)'}"></i></div><span class="sub">${v.toFixed(1)}% · ${n}×</span></div>`).join('')}</div>
   <h2>All attempts</h2><div class="tablewrap"><table><tr><th>Date</th><th>Test</th><th>Score</th><th>%</th><th>✓</th><th>✗</th><th>Skipped</th><th>Time</th><th></th></tr>
   ${[...h].reverse().map(x => `<tr><td>${fmtD(x.at)}</td><td>${esc(shortTitle(x.title))} <span class="badge">${esc(SERIES[x.series] || x.series)}</span></td><td><b>${num(x.score)}</b>/${num(x.max)}${x.key_complete ? '' : ' <span class="badge no">provisional</span>'}</td><td>${x.pct}%</td><td>${x.correct}</td><td>${x.wrong}</td><td>${x.skipped}</td><td>${fmtT(x.elapsed)}</td><td><a href="#/result/${x.id}">Review</a></td></tr>`).join('')}</table></div>
   <p style="margin-top:14px"><a class="btn" href="/api/history" download="history.json">Export history (JSON)</a></p></div>`;
}
