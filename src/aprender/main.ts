// NeuroCalc — aprender soma: passo a passo no ábaco, uma coluna por vez.
import { createAbacus } from '../shared/abacus';
import { $ } from '../shared/dom';
import { ri } from '../shared/math';
import { createSpeaker } from '../shared/speech';
import { store } from '../shared/store';
import { toast } from '../shared/toast';

type Order = 'ltr' | 'rtl';
interface Cfg { digits: 1 | 2 | 3; order: Order; speak: boolean }
interface Move { place: number; delta: number; text: string }
interface Plan { rule: string; formula: string; explain: string; moves: Move[] }
interface Step extends Plan { title: string; place: number | null; start: number; target: number }

const RODS = 7;
const PLACE = ['unidade', 'dezena', 'centena', 'milhar', 'dezena de milhar', 'centena de milhar', 'milhão'];

const cfg: Cfg = { digits: 2, order: 'ltr', speak: true, ...store.get<Partial<Cfg>>('aprender-cfg', {}) };
if (![1, 2, 3].includes(cfg.digits)) cfg.digits = 2;
if (cfg.order !== 'ltr' && cfg.order !== 'rtl') cfg.order = 'ltr';
const saveCfg = () => store.set('aprender-cfg', cfg);

// ---------- regras da soma no ábaco ----------
const pow = (p: number) => 10 ** p;
const digitAt = (v: number, p: number) => Math.floor(v / pow(p)) % 10;
const contas = (n: number) => `${n} ${n === 1 ? 'conta' : 'contas'}`;
const na = (p: number) => `na ${PLACE[p]}`;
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
    steps.push({ title: `${PLACE[p]} +${d}`, place: p, start: v, target: v + d * pow(p), ...planAdd(v, p, d) });
    v += d * pow(p);
  }
  return steps;
}

// sem zeros no segundo número: todo passo tem algo para fazer
const numNoZero = (n: number) => Number(Array.from({ length: n }, () => ri(1, 9)).join(''));
const numAny = (n: number) => ri(n === 1 ? 1 : pow(n - 1), pow(n) - 1);

// ---------- elementos e estado ----------
const probEl = $('#prob'), stepsEl = $('#steps'), ruleEl = $('#rule'), explainEl = $('#explain'), movesEl = $('#moves');
const valEl = $('#val'), msgEl = $('#msg'), abEl = $('#abaco'), nav = $('#cfg'), doneEl = $('#doneN');

let a = 0, b = 0, steps: Step[] = [], si = 0, value = 0, prog = 0, finished = false, busy = 0, primed = false;
let cum: number[] = [];
let doneCount = store.get<number>('aprender-feitas', 0);

const abacus = createAbacus(abEl, RODS, { onBead, labels: ['U', 'D', 'C', 'UM'] });

const voice = createSpeaker({ keepAlive: true });
const say = (t: string) => { if (cfg.speak && primed) voice.say(t.replace(/\s*\([^)]*\)/g, '').replace(/→/g, ',')); };
const cur = () => steps[si];

// ---------- tela ----------
function render() {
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
  abEl.querySelectorAll<SVGElement>('.col').forEach(c => {
    const p = RODS - 1 - Number(c.dataset.c);
    c.classList.toggle('hl', strong.has(p));
    c.classList.toggle('hl2', weak.has(p));
  });
  abacus(String(value));
  valEl.innerHTML = `no ábaco: <b>${value}</b>`;
  doneEl.textContent = String(doneCount);
}

function newProblem() {
  clearTimeout(busy); busy = 0;
  a = numAny(cfg.digits); b = numNoZero(cfg.digits);
  steps = buildSteps(a, b);
  value = 0; finished = false;
  msgEl.textContent = ''; msgEl.className = '';
  startStep(0);
}
function startStep(i: number) {
  si = i; prog = 0;
  const st = cur();
  cum = st.moves.reduce<number[]>((acc, m) => [...acc, acc[acc.length - 1] + m.delta * pow(m.place)], [st.start]).slice(1);
  render();
  say(`${st.title}. ${st.moves.map(m => m.text).join('. ')}`);
}

function check() {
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
  say(`Pronto. ${a} mais ${b} é ${a + b}.`);
}

function onBead(rod: number, bead: 'h' | number) {
  primed = true;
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
  if (busy || finished) return;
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
  if (busy || finished) return;
  value = cur().start; prog = 0; msgEl.textContent = '';
  render();
}

// ---------- opções ----------
function syncCfg() {
  nav.querySelectorAll<HTMLButtonElement>('[data-d]').forEach(x => { const on = String(cfg.digits) === x.dataset.d; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
  nav.querySelectorAll<HTMLButtonElement>('[data-o]').forEach(x => { const on = cfg.order === x.dataset.o; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
  nav.querySelectorAll<HTMLButtonElement>('[data-t]').forEach(x => { x.classList.toggle('on', cfg.speak); x.setAttribute('aria-pressed', String(cfg.speak)); });
}
nav.addEventListener('click', e => {
  const x = (e.target as HTMLElement).closest('button');
  if (!x) return;
  primed = true;
  if (x.dataset.d) cfg.digits = Number(x.dataset.d) as Cfg['digits'];
  else if (x.dataset.o) {
    cfg.order = x.dataset.o as Order;
    if (cfg.order === 'rtl') toast('Da direita para a esquerda também dá certo, mas o padrão do ábaco é da esquerda para a direita.');
  } else if (x.dataset.t) {
    voice.resetWarn(); cfg.speak = !cfg.speak;
    toast(cfg.speak ? 'leitura ligada' : 'leitura desligada');
    if (!cfg.speak) voice.hush();
    saveCfg(); syncCfg();
    return;
  }
  saveCfg(); syncCfg(); newProblem();
});

// ---------- controles ----------
$('#show').addEventListener('click', demo);
$('#redo').addEventListener('click', redo);
$('#new').addEventListener('click', newProblem);
for (const ev of ['pointerdown', 'keydown']) {
  document.addEventListener(ev, () => {
    if (primed) return;
    primed = true;
    if (cfg.speak) { voice.keepAwake(); if (!finished) say(`${cur().title}. ${cur().moves.map(m => m.text).join('. ')}`); }
  });
}
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (document.activeElement as HTMLElement | null)?.tagName;
  if (e.key === ' ' && tag !== 'BUTTON') { e.preventDefault(); demo(); }
  else if (e.key === 'Enter' && finished) { e.preventDefault(); newProblem(); }
  else if (e.key.toLowerCase() === 'z') redo();
  else if (e.key.toLowerCase() === 'n') newProblem();
});

// ---------- início ----------
syncCfg();
newProblem();
