// NeuroCalc — aprender: montar números no ábaco e somar passo a passo, uma coluna por vez.
import { createAbacus } from '../shared/abacus';
import { $ } from '../shared/dom';
import { ri } from '../shared/math';
import { store } from '../shared/store';
import { toast } from '../shared/toast';

type Mode = 'montar' | 'soma';
type Order = 'ltr' | 'rtl';
interface Cfg { mode: Mode; digits: 1 | 2 | 3; order: Order }
interface Move { place: number; delta: number; text: string }
interface Plan { rule: string; formula: string; explain: string; moves: Move[] }
interface Step extends Plan { title: string; place: number | null; start: number; target: number }

const RODS = 7;
const PLACE = ['unidade', 'dezena', 'centena', 'milhar', 'dezena de milhar', 'centena de milhar', 'milhão'];
const PLACES = ['unidades', 'dezenas', 'centenas', 'milhares', 'dezenas de milhar', 'centenas de milhar', 'milhões'];

const cfg: Cfg = { mode: 'montar', digits: 2, order: 'ltr', ...store.get<Partial<Cfg>>('aprender-cfg', {}) };
if (cfg.mode !== 'montar' && cfg.mode !== 'soma') cfg.mode = 'montar';
if (![1, 2, 3].includes(cfg.digits)) cfg.digits = 2;
if (cfg.order !== 'ltr' && cfg.order !== 'rtl') cfg.order = 'ltr';
const saveCfg = () => store.set('aprender-cfg', { mode: cfg.mode, digits: cfg.digits, order: cfg.order });

// ---------- regras do ábaco ----------
const pow = (p: number) => 10 ** p;
const digitAt = (v: number, p: number) => Math.floor(v / pow(p)) % 10;
const contas = (n: number) => `${n} ${n === 1 ? 'conta' : 'contas'}`;
const na = (p: number) => `na ${PLACE[p]}`;
const fmtN = (n: number) => n.toLocaleString('pt-BR');
function beadsAdd(n: number) {
  if (n < 5) return `suba ${contas(n)} de baixo`;
  if (n === 5) return 'desça a conta de cima';
  return `desça a conta de cima e suba ${contas(n - 5)} de baixo`;
}
function beadsSub(n: number) {
  if (n < 5) return `desça ${contas(n)} de baixo`;
  if (n === 5) return 'suba a conta de cima';
  return `suba a conta de cima e desça ${contas(n - 5)} de baixo`;
}
/** valor de cada conta encostada na barra: 7 → "5 + 1 + 1" */
const beadMath = (d: number) => (d === 0 ? '0' : [...(d >= 5 ? ['5'] : []), ...Array<string>(d % 5).fill('1')].join(' + '));

/** como somar d na casa p, com o ábaco mostrando v */
function planAdd(v: number, p: number, d: number): Plan {
  const x = digitAt(v, p);
  if (x + d <= 9) {
    const direct = d < 5 ? (x % 5) + d <= 4 : x < 5;
    if (direct) {
      return {
        rule: 'direto', formula: `+${d}`,
        explain: `A ${PLACE[p]} tem ${x} e há contas livres para somar ${d}: é só mover.`,
        moves: [{ place: p, delta: d, text: `${beadsAdd(d)} ${na(p)}` }],
      };
    }
    return {
      rule: 'amigos do 5', formula: `+${d} = +5 − ${5 - d}`,
      explain: `Não há ${contas(d)} de baixo livres ${na(p)}. Como ${d} + ${5 - d} = 5, some 5 (a conta de cima) e tire ${5 - d}.`,
      moves: [
        { place: p, delta: 5, text: `desça a conta de cima ${na(p)} (+5)` },
        { place: p, delta: -(5 - d), text: `${beadsSub(5 - d)} ${na(p)} (−${5 - d})` },
      ],
    };
  }
  const k = 10 - d;
  // o "vai um": +1 na coluna da esquerda (que pode, ela mesma, precisar de amigos)
  const carry = planAdd(v, p + 1, 1).moves.map(m => ({ ...m, text: `vai um → ${m.text}` }));
  if (k < 5 && x % 5 < k) {
    return {
      rule: 'amigos do 10 + amigos do 5', formula: `+${d} = +10 − 5 + ${5 - k}`,
      explain: `${x} + ${d} passa de 9. Como ${d} + ${k} = 10, some 1 na ${PLACE[p + 1]} (vale 10) e tire ${k} daqui. `
        + `Para tirar ${k} sem contas de baixo suficientes, tire 5 e devolva ${5 - k}.`,
      moves: [
        ...carry,
        { place: p, delta: -5, text: `suba a conta de cima ${na(p)} (−5)` },
        { place: p, delta: 5 - k, text: `${beadsAdd(5 - k)} ${na(p)} (+${5 - k})` },
      ],
    };
  }
  return {
    rule: 'amigos do 10', formula: `+${d} = +10 − ${k}`,
    explain: `${x} + ${d} passa de 9. Como ${d} + ${k} = 10, some 1 na ${PLACE[p + 1]} (vale 10) e tire ${k} daqui.`,
    moves: [...carry, { place: p, delta: -k, text: `${beadsSub(k)} ${na(p)} (−${k})` }],
  };
}

const placesOf = (n: number) => {
  const ps = Array.from({ length: String(n).length }, (_, i) => i).reverse(); // da maior para a menor
  return cfg.order === 'ltr' ? ps : ps.reverse();
};
const orderTxt = () => (cfg.order === 'ltr' ? 'da esquerda para a direita' : 'da direita para a esquerda');

function buildSteps(a: number, b: number): Step[] {
  const set: Move[] = placesOf(a).filter(p => digitAt(a, p)).map(p => ({
    place: p, delta: digitAt(a, p), text: `${beadsAdd(digitAt(a, p))} ${na(p)} (${digitAt(a, p)})`,
  }));
  const steps: Step[] = [{
    title: `colocar ${a}`, place: null, start: 0, target: a,
    rule: 'primeiro número', formula: String(a),
    explain: `Marque ${a} no ábaco, uma coluna por vez, ${orderTxt()}.`,
    moves: set,
  }];
  let v = a;
  for (const p of placesOf(b)) {
    const d = digitAt(b, p);
    if (!d) continue; // algarismo 0: nada muda nesta coluna
    steps.push({ title: `${PLACE[p]} +${d}`, place: p, start: v, target: v + d * pow(p), ...planAdd(v, p, d) });
    v += d * pow(p);
  }
  return steps;
}

// sem zeros no segundo número sorteado: todo passo tem algo para fazer
const numNoZero = (n: number) => Number(Array.from({ length: n }, () => ri(1, 9)).join(''));
const numAny = (n: number) => ri(n === 1 ? 1 : pow(n - 1), pow(n) - 1);

// ---------- elementos e estado ----------
const nav = $('#cfg'), abEl = $('#abaco'), valEl = $('#val'), msgEl = $('#msg'), doneEl = $('#doneN');
const montarBox = $('#montarBox'), somaBox = $('#somaBox'), ctlEl = $('#ctl');
const numIn = $<HTMLInputElement>('#numIn'), numTitle = $('#numTitle'), numSum = $('#numSum'), colsEl = $('#cols');
const sumForm = $<HTMLFormElement>('#sumForm'), sumIn = $<HTMLInputElement>('#sumIn');
const probEl = $('#prob'), stepsEl = $('#steps'), ruleEl = $('#rule'), explainEl = $('#explain'), movesEl = $('#moves');

let value = 0;                 // o que o ábaco mostra
let built = 0;                 // número digitado no modo montar
let a = 0, b = 0, steps: Step[] = [], si = 0, prog = 0, finished = false, busy = 0;
let cum: number[] = [];
let doneCount = store.get<number>('aprender-feitas', 0);
let hover: number | null = null; // casa em destaque ao passar o mouse na explicação

const abacus = createAbacus(abEl, RODS, { onBead, labels: ['U', 'D', 'C', 'UM', 'DM', 'CM', 'M'] });
const cur = () => steps[si];

// ---------- tela ----------
function highlight(strong: Set<number>, weak: Set<number>) {
  abEl.querySelectorAll<SVGElement>('.col').forEach(c => {
    const p = RODS - 1 - Number(c.dataset.c);
    c.classList.toggle('hl', strong.has(p));
    c.classList.toggle('hl2', weak.has(p));
  });
}

function render() {
  const montar = cfg.mode === 'montar';
  montarBox.hidden = !montar; somaBox.hidden = montar; ctlEl.hidden = montar;
  nav.querySelectorAll<HTMLElement>('.soma-only').forEach(el => { el.hidden = montar; });
  abacus(String(value));
  valEl.innerHTML = `no ábaco: <b>${fmtN(value)}</b>`;
  doneEl.textContent = String(doneCount);
  if (montar) renderMontar(); else renderSoma();
}

function renderMontar() {
  msgEl.textContent = '';
  const v = built;
  if (!v) {
    numTitle.textContent = 'digite um número para ver como ele fica no ábaco';
    numSum.textContent = '';
    colsEl.innerHTML = '';
    highlight(new Set(), new Set());
    return;
  }
  const len = String(v).length;
  const ps = Array.from({ length: len }, (_, i) => len - 1 - i); // da maior para a menor
  numTitle.innerHTML = `como montar <b>${fmtN(v)}</b> <span class="dim">· da esquerda para a direita</span>`;
  numSum.textContent = `${fmtN(v)} = ` + ps.filter(p => digitAt(v, p)).map(p => {
    const d = digitAt(v, p);
    return `${d} ${d === 1 ? PLACE[p] : PLACES[p]}`;
  }).join(' + ');
  colsEl.innerHTML = ps.map(p => {
    const d = digitAt(v, p);
    return `<li data-p="${p}" class="${d ? '' : 'zero'}"><span class="pl">${PLACE[p]}</span><b>${d}</b>`
      + `<span class="how">${d ? beadsAdd(d) : 'haste vazia: nenhuma conta na barra'}</span><span class="calc">${beadMath(d)}</span></li>`;
  }).join('');
  const strong = new Set<number>(hover !== null ? [hover] : []);
  highlight(strong, new Set(ps));
}

function renderSoma() {
  const st = cur();
  probEl.innerHTML = `${a} <span class="op">+</span> ${b}`;
  stepsEl.innerHTML = steps.map((s, i) => `<span class="${i < si || finished ? 'ok' : i === si ? 'cur' : ''}">${i + 1}. ${s.title}</span>`).join('');
  if (finished) {
    ruleEl.innerHTML = `<b>pronto!</b><code>${a} + ${b} = ${a + b}</code>`;
    explainEl.textContent = `Você somou ${orderTxt()}, uma coluna por vez. Aperte enter para uma nova conta.`;
    movesEl.innerHTML = '';
  } else {
    ruleEl.innerHTML = `<b>${st.rule}</b><code>${st.formula}</code>`;
    explainEl.textContent = st.explain;
    movesEl.innerHTML = st.moves.map((m, i) => `<li class="${i < prog ? 'done' : i === prog ? 'cur' : ''}">${m.text}</li>`).join('');
  }
  // colunas em destaque: a do passo (forte) e as do vai-um (fraca)
  const strong = new Set<number>(), weak = new Set<number>();
  if (!finished) {
    if (st.place === null) st.moves.forEach(m => strong.add(m.place));
    else { strong.add(st.place); st.moves.forEach(m => { if (m.place !== st.place) weak.add(m.place); }); }
  }
  highlight(strong, weak);
}

// ---------- modo montar ----------
function setBuilt(v: number) {
  built = v; value = v;
  numIn.value = v ? String(v) : '';
  render();
}
numIn.addEventListener('input', () => {
  const v = numIn.value.replace(/\D/g, '').slice(0, RODS);
  built = value = v ? Number(v) : 0;
  numIn.value = v;
  render();
});
colsEl.addEventListener('mouseover', e => {
  const li = (e.target as HTMLElement).closest<HTMLElement>('li[data-p]');
  const p = li ? Number(li.dataset.p) : null;
  if (p !== hover) { hover = p; renderMontar(); }
});
colsEl.addEventListener('mouseleave', () => { hover = null; renderMontar(); });

// ---------- modo soma ----------
function startProblem(x: number, y: number) {
  clearTimeout(busy); busy = 0;
  a = x; b = y;
  steps = buildSteps(a, b);
  value = 0; finished = false;
  msgEl.textContent = ''; msgEl.className = '';
  startStep(0);
}
const newProblem = () => startProblem(numAny(cfg.digits), numNoZero(cfg.digits));
function startStep(i: number) {
  si = i; prog = 0;
  const st = cur();
  cum = st.moves.reduce<number[]>((acc, m) => [...acc, acc[acc.length - 1] + m.delta * pow(m.place)], [st.start]).slice(1);
  render();
}
sumForm.addEventListener('submit', e => {
  e.preventDefault();
  const m = sumIn.value.match(/^\s*(\d{1,4})\s*[+\s]\s*(\d{1,4})\s*$/);
  if (!m || !Number(m[1]) || !Number(m[2])) { toast('Digite assim: 47 + 85 (até 4 algarismos em cada número).'); return; }
  startProblem(Number(m[1]), Number(m[2]));
  sumIn.blur();
});

function check() {
  if (cfg.mode === 'montar') { setBuilt(value); return; }
  if (finished) { render(); return; }
  const st = cur();
  if (value === st.target) {
    prog = st.moves.length;
    msgEl.textContent = 'certo!'; msgEl.className = 'good';
    render();
    busy = window.setTimeout(() => {
      busy = 0; msgEl.textContent = '';
      if (si + 1 < steps.length) startStep(si + 1);
      else finish();
    }, 800);
    return;
  }
  const idx = cum.lastIndexOf(value);
  if (idx >= 0) prog = Math.max(prog, idx + 1);
  const onTrack = value === st.start || idx >= 0;
  msgEl.textContent = onTrack ? '' : `o ábaco mostra ${value}. Confira as contas ou clique em "refazer passo".`;
  msgEl.className = '';
  render();
}
function finish() {
  finished = true;
  doneCount++; store.set('aprender-feitas', doneCount);
  msgEl.textContent = `${a} + ${b} = ${a + b}`; msgEl.className = 'good big';
  render();
}

function onBead(rod: number, bead: 'h' | number) {
  if (busy) return;
  const p = RODS - 1 - rod;
  const x = digitAt(value, p);
  let nx: number;
  if (bead === 'h') nx = x >= 5 ? x - 5 : x + 5;
  else nx = (x >= 5 ? 5 : 0) + (bead < x % 5 ? bead : bead + 1);
  value += (nx - x) * pow(p);
  check();
}

/** mostra o passo atual sozinho, um movimento por vez */
function demo() {
  if (cfg.mode !== 'soma' || busy || finished) return;
  const st = cur();
  value = st.start; prog = 0; msgEl.textContent = '';
  render();
  let i = 0;
  const tick = () => {
    if (i >= st.moves.length) { busy = 0; check(); return; }
    value = cum[i]; prog = ++i;
    render();
    busy = window.setTimeout(tick, 900);
  };
  busy = window.setTimeout(tick, 500);
}
function redo() {
  if (cfg.mode !== 'soma' || busy || finished) return;
  value = cur().start; prog = 0; msgEl.textContent = '';
  render();
}

// ---------- opções ----------
function setMode(m: Mode) {
  cfg.mode = m; saveCfg(); syncCfg();
  clearTimeout(busy); busy = 0;
  if (m === 'montar') { setBuilt(built); numIn.focus(); }
  else newProblem();
}
function syncCfg() {
  const mark = (sel: string, on: (x: HTMLButtonElement) => boolean) => nav.querySelectorAll<HTMLButtonElement>(sel).forEach(x => {
    x.classList.toggle('on', on(x)); x.setAttribute('aria-pressed', String(on(x)));
  });
  mark('[data-mode]', x => cfg.mode === x.dataset.mode);
  mark('[data-d]', x => String(cfg.digits) === x.dataset.d);
  mark('[data-o]', x => cfg.order === x.dataset.o);
}
nav.addEventListener('click', e => {
  const x = (e.target as HTMLElement).closest('button');
  if (!x) return;
  if (x.dataset.mode) { setMode(x.dataset.mode as Mode); return; }
  if (x.dataset.d) cfg.digits = Number(x.dataset.d) as Cfg['digits'];
  else if (x.dataset.o) {
    cfg.order = x.dataset.o as Order;
    if (cfg.order === 'rtl') toast('Da direita para a esquerda também dá certo, mas o padrão do ábaco é da esquerda para a direita.');
  }
  saveCfg(); syncCfg(); newProblem();
});

// ---------- controles ----------
$('#show').addEventListener('click', demo);
$('#redo').addEventListener('click', redo);
$('#new').addEventListener('click', newProblem);
$('#clear').addEventListener('click', () => { setBuilt(0); numIn.focus(); });
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (document.activeElement as HTMLElement | null)?.tagName;
  if (tag === 'INPUT') return; // digitando: sem atalhos
  if (cfg.mode === 'montar') {
    if (/^\d$/.test(e.key)) numIn.focus(); // começar a digitar em qualquer lugar
    return;
  }
  if (e.key === ' ' && tag !== 'BUTTON') { e.preventDefault(); demo(); }
  else if (e.key === 'Enter' && finished) { e.preventDefault(); newProblem(); }
  else if (e.key.toLowerCase() === 'z') redo();
  else if (e.key.toLowerCase() === 'n') newProblem();
});

// ---------- início ----------
syncCfg();
newProblem();          // deixa uma conta pronta para o modo soma
setMode(cfg.mode);
