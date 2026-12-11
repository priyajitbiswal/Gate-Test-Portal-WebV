// Scientific calculator for the exam screen, modelled on the GATE virtual calculator.
// Expressions are evaluated by the small parser below, never with eval().
const Calc = (() => {
  let panel = null, expr = '', ans = 0, mem = 0, deg = true, inv = false, justEvaluated = false;

  /* ---------------------------------------------------------------- evaluation */
  const FUNCS = {
    sin: x => Math.sin(toRad(x)), cos: x => Math.cos(toRad(x)), tan: x => trigTan(x),
    'sin⁻¹': x => fromRad(Math.asin(x)), 'cos⁻¹': x => fromRad(Math.acos(x)), 'tan⁻¹': x => fromRad(Math.atan(x)),
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, 'sinh⁻¹': Math.asinh, 'cosh⁻¹': Math.acosh, 'tanh⁻¹': Math.atanh,
    log: Math.log10, ln: Math.log, log2: Math.log2, '√': Math.sqrt, '∛': Math.cbrt, abs: Math.abs, exp: Math.exp,
    root: (n, x) => (x < 0 && Math.round(n) % 2 === 1 ? -Math.pow(-x, 1 / n) : Math.pow(x, 1 / n)),
    logb: (b, x) => Math.log(x) / Math.log(b),
  };
  const toRad = x => (deg ? x * Math.PI / 180 : x);
  const fromRad = x => (deg ? x * 180 / Math.PI : x);
  const trigTan = x => { if (deg && Math.abs((((x % 180) + 180) % 180) - 90) < 1e-12) return NaN; return Math.tan(toRad(x)); };
  const fact = n => { if (n < 0 || n !== Math.floor(n) || n > 170) return NaN; let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };

  const TOKEN = /\s*(\d+\.?\d*(?:E[+-]?\d+)?|\.\d+|sinh⁻¹|cosh⁻¹|tanh⁻¹|sin⁻¹|cos⁻¹|tan⁻¹|log2|[a-zA-Z]+|π|√|∛|[-+×÷*/^()!%−,])/y;
  function tokenize(s) {
    const out = []; TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < s.length) {
      const at = TOKEN.lastIndex, m = TOKEN.exec(s);
      if (!m) { if (/^\s*$/.test(s.slice(at))) break; throw new Error('Syntax error'); }
      out.push(m[1] === '−' ? '-' : m[1] === '×' ? '*' : m[1] === '÷' ? '/' : m[1]);
    }
    return out;
  }
  function evaluate(s) {
    const t = tokenize(s); let i = 0;
    const peek = () => t[i], take = x => { if (t[i] !== x) throw new Error('Syntax error'); i++; };
    const startsValue = x => x !== undefined && (/^[\d.]/.test(x) || x === '(' || x === 'π' || x === 'e' || x === 'Ans' || x in FUNCS);
    function expression() {
      let v = term();
      while (peek() === '+' || peek() === '-') v = t[i++] === '+' ? v + term() : v - term();
      return v;
    }
    function term() {
      let v = unary();
      for (;;) {
        const op = peek();
        if (op === '*') { i++; v *= unary(); }
        else if (op === '/') { i++; v /= unary(); }
        else if (op === 'mod') { i++; const d = unary(); v = ((v % d) + d) % d; }
        else if (startsValue(op)) v *= unary();          // implicit multiplication: 2π, 3(4), 2sin(30)
        else return v;
      }
    }
    function unary() { if (peek() === '-') { i++; return -unary(); } if (peek() === '+') { i++; return unary(); } return power(); }
    function power() { const b = postfix(); if (peek() === '^') { i++; return Math.pow(b, unary()); } return b; }
    function postfix() {
      let v = primary();
      while (peek() === '!' || peek() === '%') v = t[i++] === '!' ? fact(v) : v / 100;
      return v;
    }
    function primary() {
      const x = t[i++];
      if (x === undefined) throw new Error('Syntax error');
      if (/^[\d.]/.test(x)) return parseFloat(x);
      if (x === 'π') return Math.PI;
      if (x === 'e') return Math.E;
      if (x === 'Ans') return ans;
      if (x === '(') { const v = expression(); if (peek() === ')') i++; return v; }   // closing ) may be left off
      if (x in FUNCS) {
        take('('); const args = [expression()];
        while (peek() === ',') { i++; args.push(expression()); }
        if (peek() === ')') i++;
        if (args.length !== FUNCS[x].length) throw new Error('Syntax error');
        return FUNCS[x](...args);
      }
      throw new Error('Syntax error');
    }
    const v = expression();
    if (i < t.length) throw new Error('Syntax error');
    return v;
  }
  const fmt = v => {
    if (!Number.isFinite(v)) return Number.isNaN(v) ? 'Math error' : (v > 0 ? '∞' : '−∞');
    if (Math.abs(v) < 1e-12) return '0';
    const a = Math.abs(v);
    return (a >= 1e12 || a < 1e-7) ? v.toExponential(9).replace(/\.?0+e/, 'e') : String(+v.toPrecision(12));
  };

  /* ---------------------------------------------------------------- keys */
  // [label, inserted text, title, inverse label, inverse text]
  const SCI = [
    ['sin', 'sin(', 'sine', 'sin⁻¹', 'sin⁻¹('], ['cos', 'cos(', 'cosine', 'cos⁻¹', 'cos⁻¹('], ['tan', 'tan(', 'tangent', 'tan⁻¹', 'tan⁻¹('],
    ['sinh', 'sinh(', 'hyperbolic sine', 'sinh⁻¹', 'sinh⁻¹('], ['cosh', 'cosh(', 'hyperbolic cosine', 'cosh⁻¹', 'cosh⁻¹('], ['tanh', 'tanh(', 'hyperbolic tangent', 'tanh⁻¹', 'tanh⁻¹('],
    ['log', 'log(', 'log base 10', '10ˣ', '10^('], ['ln', 'ln(', 'natural log', 'eˣ', 'e^('], ['log₂', 'log2(', 'log base 2', '2ˣ', '2^('],
    ['logᵧx', 'logb(', 'log of x to base y: logb(y, x)'], ['x²', '^2', 'square'], ['x³', '^3', 'cube'],
    ['xʸ', '^', 'power'], ['√', '√(', 'square root'], ['∛', '∛(', 'cube root'],
    ['ʸ√x', 'root(', 'y-th root of x: root(y, x)'], ['1/x', '^(-1)', 'reciprocal'], ['n!', '!', 'factorial'],
    ['π', 'π', 'pi'], ['e', 'e', 'Euler’s number'], ['|x|', 'abs(', 'absolute value'],
    ['mod', ' mod ', 'remainder'], [',', ',', 'separates the two values of logᵧx and ʸ√x'], ['%', '%', 'percent'],
  ];
  const PAD = [
    ['MC', 'mc'], ['MR', 'mr'], ['MS', 'ms'], ['M+', 'm+'], ['M−', 'm-'],
    ['(', '('], [')', ')'], ['⌫', 'back'], ['C', 'clear'], ['±', 'neg'],
    ['7', '7'], ['8', '8'], ['9', '9'], ['÷', '÷'], ['Ans', 'Ans'],
    ['4', '4'], ['5', '5'], ['6', '6'], ['×', '×'], ['EXP', '×10^('],
    ['1', '1'], ['2', '2'], ['3', '3'], ['−', '−'], ['=', 'eq'],
    ['0', '0'], ['.', '.'], ['+', '+'],
  ];
  const ACTIONS = new Set(['mc', 'mr', 'ms', 'm+', 'm-', 'back', 'clear', 'neg', 'eq']);

  function press(k) {
    const res = $('#cres', panel);
    if (k === 'eq') return calc();
    if (k === 'clear') { expr = ''; res.textContent = '0'; res.classList.remove('err'); return render(); }
    if (k === 'back') { expr = expr.replace(/((?:sinh|cosh|tanh|sin|cos|tan)(?:⁻¹)?\(|(?:log2|logb|log|ln|abs|root)\(| mod |Ans|×10\^\(|.)$/, ''); justEvaluated = false; return render(); }
    if (k === 'neg') { expr = expr ? `−(${expr})` : '−'; justEvaluated = false; return render(); }
    if (k === 'mc') { mem = 0; return render(); }
    if (k === 'mr') { const v = String(mem).replace('e', 'E'); insert(mem < 0 ? `(${v})` : v); return; }   // E: 1E-8 style, not the constant e
    if (k === 'ms' || k === 'm+' || k === 'm-') {
      const v = current(); if (v === null) return;
      mem = k === 'ms' ? v : k === 'm+' ? mem + v : mem - v; return render();
    }
    insert(k);
  }
  function insert(s) {
    // after "=", an operator continues from the answer; a number starts a new expression
    if (justEvaluated) expr = /^[-+×÷^!% ]|^−|^×10/.test(s) || s === '%' ? 'Ans' : '';
    justEvaluated = false; expr += s; render();
  }
  function current() {
    if (!expr) return ans;
    try { const v = evaluate(expr); return Number.isFinite(v) ? v : null; } catch { return null; }
  }
  function calc() {
    if (!expr) return;
    const res = $('#cres', panel);
    try {
      const v = evaluate(expr);
      res.textContent = fmt(v); res.classList.toggle('err', !Number.isFinite(v));
      if (Number.isFinite(v)) { ans = v; justEvaluated = true; }
    } catch (e) { res.textContent = e.message; res.classList.add('err'); }
    render();
  }
  function render() {
    $('#cexpr', panel).textContent = expr || ' ';
    $('#cmem', panel).textContent = mem ? 'M' : '';
    $('#cmode', panel).textContent = deg ? 'DEG' : 'RAD';
    $$('.cdeg button', panel).forEach(b => b.classList.toggle('on', (b.dataset.m === 'deg') === deg));
    $('#cinv', panel).classList.toggle('on', inv);
    $$('[data-sci]', panel).forEach(b => { const k = SCI[+b.dataset.sci]; b.textContent = inv && k[3] ? k[3] : k[0]; });
  }

  /* ---------------------------------------------------------------- panel */
  function build() {
    panel = document.createElement('div');
    panel.className = 'calc'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Scientific calculator'); panel.tabIndex = -1;
    panel.innerHTML = `<div class="chead"><b>Scientific Calculator</b><span class="sp"></span><button class="cx" title="Close (Esc)" aria-label="Close">✕</button></div>
      <div class="cscreen"><div class="cflags"><span id="cmode"></span><span id="cmem"></span></div><div id="cexpr"></div><div id="cres">0</div></div>
      <div class="crow"><div class="cdeg"><button data-m="deg">Deg</button><button data-m="rad">Rad</button></div><button id="cinv" title="Inverse functions">Inv</button></div>
      <div class="csci">${SCI.map((k, i) => `<button data-sci="${i}" title="${k[2]}">${k[0]}</button>`).join('')}</div>
      <div class="cpad">${PAD.map(([l, k]) => `<button data-k="${k}" class="${ACTIONS.has(k) || /^m/.test(k) ? 'fn' : ''} ${k === 'eq' ? 'eq' : ''} ${/^\d$|\./.test(k) ? 'num' : ''}">${l}</button>`).join('')}</div>`;
    document.body.appendChild(panel);
    $('.cx', panel).onclick = close;
    $$('.cdeg button', panel).forEach(b => b.onclick = () => { deg = b.dataset.m === 'deg'; render(); });
    $('#cinv', panel).onclick = () => { inv = !inv; render(); };
    $$('[data-sci]', panel).forEach(b => b.onclick = () => { const k = SCI[+b.dataset.sci]; insert(inv && k[4] ? k[4] : k[1]); if (inv) { inv = false; render(); } });
    $$('[data-k]', panel).forEach(b => b.onclick = () => press(b.dataset.k));
    // typing goes to the calculator, not to the exam's A-D / M / arrow shortcuts
    panel.addEventListener('keydown', e => {
      e.stopPropagation();
      const k = e.key, map = { '*': '×', '/': '÷', '-': '−', Enter: 'eq', '=': 'eq', Backspace: 'back', Delete: 'clear' };
      if (k === 'Escape' || (e.altKey && k.toLowerCase() === 'c')) { close(); e.preventDefault(); return; }
      if (/^[\d.+()^!%,]$/.test(k)) { insert(k); e.preventDefault(); }
      else if (map[k]) { press(map[k]); e.preventDefault(); }
    });
    drag($('.chead', panel));
    render();
  }
  function drag(handle) {
    handle.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      const r = panel.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      handle.setPointerCapture(e.pointerId);
      const move = ev => {
        const x = Math.min(Math.max(0, ev.clientX - dx), innerWidth - r.width), y = Math.min(Math.max(0, ev.clientY - dy), innerHeight - 40);
        panel.style.left = x + 'px'; panel.style.top = y + 'px'; panel.style.right = panel.style.bottom = 'auto';
      };
      const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
      handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up);
    });
  }
  function open() { if (!panel) build(); panel.classList.remove('hidden'); panel.focus(); }
  function close() { if (panel) panel.classList.add('hidden'); }
  const toggle = () => (panel && !panel.classList.contains('hidden') ? close() : open());
  // a fresh calculator for every test: memory and answers do not carry over
  function reset() { if (panel) panel.remove(); panel = null; expr = ''; ans = 0; mem = 0; inv = false; justEvaluated = false; }
  return { open, close, toggle, reset, evaluate };
})();
