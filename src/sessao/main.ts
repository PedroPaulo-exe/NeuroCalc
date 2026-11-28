// NeuroCalc — sessão: 10 questões, 40 segundos por questão, média de acertos no final.
import { createAbacus } from '../shared/abacus';
import { $ } from '../shared/dom';
import { createMic, parseNum, strip } from '../shared/listen';
import { OPS, SYM, type Op, type Problem, dayKey, fmt, fmtHTML, ri, sayP } from '../shared/math';
import { createSpeaker } from '../shared/speech';
import { store } from '../shared/store';
import { toast } from '../shared/toast';

type Level = '2x1' | '2x2';
type Phase = 'idle' | 'run' | 'pause' | 'feedback' | 'done';
type AddLen = 2 | 3;
interface Cfg { ops: Op[]; level: Level; addLen: AddLen; speak: boolean; listen: boolean }
interface Result { p: Problem; given: string; ok: boolean; ms: number; timeout: boolean }
interface Session { d: string; ok: number; n: number; ms: number; g?: string; ops?: Op[]; a?: AddLen; l?: Level; to?: number }

const Q = 10;          // questões por sessão
const LIMIT = 40000;   // 40 segundos por questão
const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M6 4l15 8-15 8z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
};

const cfg: Cfg = { ops: [...OPS], level: '2x1', addLen: 2, speak: true, listen: false, ...store.get<Partial<Cfg>>('sessao-cfg', {}) };
if (cfg.addLen !== 2 && cfg.addLen !== 3) cfg.addLen = 2;
if (!Array.isArray(cfg.ops) || !cfg.ops.length) cfg.ops = [...OPS];
const saveCfg = () => store.set('sessao-cfg', cfg);
const history = store.get<Session[]>('sessoes', []);

// ---------- contas ----------
const num = (n: number) => ri(10 ** (n - 1), 10 ** n - 1);
function make(op: Op): Problem {
  if (op === 'add') {
    const n = cfg.addLen;
    const a = num(n), b = num(n);
    return { op, terms: [a, b], answer: a + b };
  }
  if (op === 'sub') {
    const n = cfg.addLen;
    let a = num(n), b = num(n);
    while (a === b) b = num(n);
    if (b > a) [a, b] = [b, a];
    return { op, terms: [a, b], answer: a - b };
  }
  if (op === 'mul') {
    const a = num(2);
    const b = cfg.level === '2x1' ? ri(2, 9) : ri(11, 99);
    return { op, terms: [a, b], answer: a * b };
  }
  // divisão exata: o resultado tem 2 algarismos
  const q = num(2);
  const d = cfg.level === '2x1' ? ri(2, 9) : ri(11, 99);
  return { op, terms: [q * d, d], answer: q };
}
function makeSet(): Problem[] {
  const out: Problem[] = [];
  // distribui as operações escolhidas de forma equilibrada e embaralha
  const ops: Op[] = Array.from({ length: Q }, (_, i) => cfg.ops[i % cfg.ops.length]);
  for (let i = ops.length - 1; i > 0; i--) { const j = ri(0, i); [ops[i], ops[j]] = [ops[j], ops[i]]; }
  for (const op of ops) {
    let p = make(op);
    for (let k = 0; k < 10 && out.some(o => o.terms.join() === p.terms.join() && o.op === p.op); k++) p = make(op);
    out.push(p);
  }
  return out;
}
// ---------- nota final ----------
// Tempo de referência de um mestre (dan) no ábaco físico, já contando digitar a resposta.
// A nota compara o seu tempo médio com esse tempo, e exige uma taxa mínima de acertos.
function par(p: Problem): number {
  const big = p.terms[1] >= 10; // 2 × 2 ou divisor de 2 algarismos
  if (p.op === 'add' || p.op === 'sub') return String(p.terms[0]).length >= 3 ? 3 : 2;
  if (p.op === 'mul') return big ? 5 : 2.5;
  return big ? 6 : 3;
}
const GRADES = [
  { g: 'SS', x: 1, acc: 100, what: 'nível de mestre' },
  { g: 'S', x: 2, acc: 90, what: 'avançado (dan)' },
  { g: 'A', x: 3.5, acc: 80, what: 'muito bom' },
  { g: 'B', x: 6, acc: 70, what: 'bom' },
  { g: 'C', x: 10, acc: 50, what: 'em progresso' },
];
function grade(rs: Result[], avgMs: number) {
  const base = rs.reduce((t, r) => t + par(r.p), 0) / rs.length;
  const acc = (rs.filter(r => r.ok).length / rs.length) * 100;
  const sec = avgMs / 1000;
  const scale = GRADES.map(t => ({ ...t, max: Math.round(base * t.x * 10) / 10 }));
  const hit = scale.find(t => sec <= t.max && acc >= t.acc);
  return { g: hit ? hit.g : 'D', what: hit ? hit.what : 'continue treinando', scale };
}
// tempo de mestre esperado para as opções atuais (média das operações escolhidas)
function cfgPar() {
  const one = (op: Op): number => op === 'add' || op === 'sub' ? (cfg.addLen === 3 ? 3 : 2)
    : op === 'mul' ? (cfg.level === '2x2' ? 5 : 2.5) : (cfg.level === '2x2' ? 6 : 3);
  return cfg.ops.reduce((t, o) => t + one(o), 0) / cfg.ops.length;
}
const scaleHTML = (base: number, cur?: string) =>
  GRADES.map(t => `<span class="${t.g === cur ? 'on' : ''}"><b class="gl g-${t.g}">${t.g}</b> até ${(Math.round(base * t.x * 10) / 10).toFixed(1)}s · ${t.acc}%+</span>`).join('')
  + `<span class="${cur === 'D' ? 'on' : ''}"><b class="gl g-D">D</b> acima disso</span>`;

// ---------- elementos ----------
const idleEl = $('#idle'), runEl = $('#run'), resEl = $('#res'), histEl = $('#historico'), nav = $('#cfg'), idleScale = $('#idleScale');
const qnEl = $('#qn'), dotsEl = $('#dots'), secsEl = $('#secs'), barEl = $('#bar'), barI = barEl.firstElementChild as HTMLElement;
const stage = $('#stage'), probEl = $('#prob'), ansEl = $('#ans'), msgEl = $('#msg'), inp = $<HTMLInputElement>('#inp');
const ppBtn = $('#pp'), avgEl = $('#avg'), descEl = $('#desc');

// ---------- estado ----------
let phase: Phase = 'idle';
let set: Problem[] = [];
let results: Result[] = [];
let qi = 0;
let left = LIMIT;
let last = performance.now();
let feedbackT = 0;
let primed = false;
const cur = () => set[qi];

// ---------- ábaco ----------
const abacus = createAbacus($('#abaco'));

// ---------- voz ----------
const voice = createSpeaker({ keepAlive: true });
function speak(text: string, force = false) {
  if ((!cfg.speak && !force) || !primed) return;
  voice.say(text);
}
const hush = voice.hush;

function command(raw: string): boolean {
  const t = strip(raw);
  if (/desligar (o )?microfone/.test(t)) { mic.stop(); toast('microfone desligado'); return true; }
  if (/\b(play|comecar|comeca|iniciar|inicia|jogar|vamos)\b/.test(t)) { if (phase === 'idle' || phase === 'done') play(); else if (phase === 'pause') resume(); return true; }
  if (/\bpaus/.test(t)) { pause(); return true; }
  if (/continu|retom|voltar/.test(t)) { resume(); return true; }
  if (/pular|proxim|passa/.test(t)) { skip(); return true; }
  if (/repet|de novo|outra vez/.test(t)) { if (phase === 'run') speak(sayP(cur()), true); return true; }
  if (/\b(parar|pare|encerrar|sair)\b/.test(t)) { stopSession(); return true; }
  return false;
}
let consumed = false;
function onVoice(text: string, final: boolean) {
  if (consumed) { if (final) consumed = false; return; }
  if (voice.isSpeaking()) return;
  if (final && command(text)) return;
  if (phase !== 'run') return;
  const n = parseNum(text);
  if (n === null) return;
  if (n === cur().answer) { setTyped(String(n)); resolve(String(n)); if (!final) consumed = true; }
  else if (final) resolve(String(n));
}
const mic = createMic({
  isOn: () => cfg.listen,
  setOn: on => { cfg.listen = on; saveCfg(); syncCfg(); },
  onText: onVoice,
});

// ---------- telas ----------
function view(v: 'idle' | 'run' | 'res' | 'hist') {
  histEl.hidden = v !== 'hist';
  document.body.classList.toggle('in-hist', v === 'hist');
  idleEl.hidden = v !== 'idle';
  runEl.hidden = v !== 'run';
  resEl.hidden = v !== 'res';
  document.body.classList.toggle('running', phase === 'run' || phase === 'feedback');
}
function renderDots() {
  dotsEl.innerHTML = Array.from({ length: Q }, (_, i) => {
    const r = results[i];
    const c = r ? (r.ok ? 'ok' : 'x') : i === qi ? 'cur' : '';
    return `<i class="${c}"></i>`;
  }).join('');
}
function renderClock() {
  const s = Math.max(0, left / 1000);
  const low = s <= 5;
  secsEl.innerHTML = `${Math.ceil(s)}<small>s</small>`;
  secsEl.classList.toggle('low', low);
  barEl.classList.toggle('low', low);
  barI.style.width = `${(left / LIMIT) * 100}%`;
}
function setTyped(v: string) {
  inp.value = v;
  const want = String(cur().answer);
  ansEl.className = v.length >= want.length && v !== want ? 'bad' : '';
  ansEl.innerHTML = `<span class="eq">=</span>${v}<span class="caret"></span>`;
  abacus(v);
}
function setPP() {
  const paused = phase === 'pause';
  ppBtn.innerHTML = paused ? `${ICON.play}<span>continuar</span>` : `${ICON.pause}<span>pausar</span>`;
  ppBtn.title = paused ? 'Continuar (esc)' : 'Pausar (esc)';
}
function renderAvg() {
  if (!history.length) { avgEl.innerHTML = 'nenhuma sessão ainda'; return; }
  const pct = Math.round(history.reduce((s, h) => s + h.ok / h.n, 0) / history.length * 100);
  const contas = history.reduce((t, h) => t + h.n, 0);
  avgEl.innerHTML = `média geral <b>${pct}%</b> · <b>${history.length}</b> ${history.length === 1 ? 'sessão' : 'sessões'} · <b>${contas}</b> contas`;
}

// ---------- histórico ----------
const plural = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;
const cfgLabel = (h: Session) => {
  if (!h.ops) return '—';
  const parts: string[] = [];
  const as = h.ops.filter(o => o === 'add' || o === 'sub').map(o => SYM[o]).join(' ');
  const md = h.ops.filter(o => o === 'mul' || o === 'div').map(o => SYM[o]).join(' ');
  if (as) parts.push(`${as} ${h.a ?? 2} alg.`);
  if (md) parts.push(`${md} ${h.l === '2x2' ? '2×2' : '2×1'}`);
  return parts.join(' · ');
};
let histMore = 20, histFrom: 'idle' | 'res' = 'idle';
function openHist() {
  if (phase === 'run' || phase === 'feedback' || phase === 'pause') return;
  histFrom = phase === 'done' ? 'res' : 'idle';
  histMore = 20; renderHist(); view('hist');
}
function closeHist() { view(histFrom); }
function renderHist() {
  if (!history.length) {
    histEl.innerHTML = `<div class="hhead"><h2>histórico</h2><button class="lnk" data-h="back">voltar</button></div><p class="empty">Nenhuma sessão ainda. Termine uma sessão de 10 questões e ela aparece aqui.</p>`;
    return;
  }
  const now = new Date(), todayK = dayKey(now);
  const byDay = new Map<string, Session[]>();
  for (const h of history) { const k = dayKey(new Date(h.d)); (byDay.get(k) ?? byDay.set(k, []).get(k)!).push(h); }
  const sum = (a: Session[], f: (h: Session) => number) => a.reduce((t, h) => t + f(h), 0);
  const contas = sum(history, h => h.n), acertos = sum(history, h => h.ok);
  const tempo = sum(history, h => h.ms * h.n) / 1000;
  const todays = byDay.get(todayK) ?? [];
  const start7 = new Date(now); start7.setHours(0, 0, 0, 0); start7.setDate(start7.getDate() - 6);
  const week = history.filter(h => new Date(h.d) >= start7);
  // dias seguidos (conta a partir de hoje, ou de ontem se hoje ainda não treinou)
  let streak = 0; const c = new Date(now); c.setHours(12);
  if (!byDay.has(todayK)) c.setDate(c.getDate() - 1);
  while (byDay.has(dayKey(c))) { streak++; c.setDate(c.getDate() - 1); }
  let best = 0, run = 0; const keys = [...byDay.keys()].sort();
  for (let i = 0; i < keys.length; i++) {
    const prev = i ? new Date(keys[i - 1] + 'T12:00') : null, curD = new Date(keys[i] + 'T12:00');
    run = prev && Math.round((curD.getTime() - prev.getTime()) / 864e5) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  const fmtT = (s: number) => s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round(s % 3600 / 60)}min` : s >= 60 ? `${Math.round(s / 60)}min` : `${Math.round(s)}s`;
  // atividade: últimas 15 semanas, uma coluna por semana (dom → sáb)
  const WEEKS = 15, end = new Date(now); end.setHours(12, 0, 0, 0);
  const first = new Date(end); first.setDate(first.getDate() - first.getDay() - (WEEKS - 1) * 7);
  let cells = '';
  for (let w = 0; w < WEEKS; w++) for (let d = 0; d < 7; d++) {
    const day = new Date(first); day.setDate(first.getDate() + w * 7 + d);
    if (day > end) { cells += '<i class="fut"></i>'; continue; }
    const n = byDay.get(dayKey(day))?.length ?? 0;
    const lv = n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : n <= 5 ? 3 : 4;
    cells += `<i class="l${lv}" title="${day.toLocaleDateString('pt-BR')}: ${plural(n, 'sessão', 'sessões')}"></i>`;
  }
  // notas
  const graded = history.filter(h => h.g);
  const gc = ['SS', 'S', 'A', 'B', 'C', 'D'].map(g => ({ g, n: graded.filter(h => h.g === g).length }));
  const gmax = Math.max(1, ...gc.map(x => x.n));
  const order = ['D', 'C', 'B', 'A', 'S', 'SS'];
  const bestG = graded.length ? graded.reduce((b, h) => order.indexOf(h.g!) > order.indexOf(b) ? h.g! : b, 'D') : '—';
  const rows = history.slice().reverse().slice(0, histMore).map(h => {
    const d = new Date(h.d);
    return `<tr><td>${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} <span class="dim">${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span></td>
      <td>${cfgLabel(h)}</td><td class="r">${h.ok}/${h.n}</td><td class="r">${(h.ms / 1000).toFixed(1)}s</td><td class="r">${h.g ? `<b class="gl g-${h.g}">${h.g}</b>` : '<span class="dim">—</span>'}</td></tr>`;
  }).join('');
  histEl.innerHTML = `
    <div class="hhead"><h2>histórico</h2><button class="lnk" data-h="back">voltar <kbd>esc</kbd></button></div>
    <div class="kpis">
      <div>sessões feitas<b>${history.length}</b></div>
      <div>contas feitas<b>${contas}</b><span>${acertos} certas · ${Math.round(acertos / contas * 100)}%</span></div>
      <div>sessões hoje<b>${todays.length}</b><span>${sum(todays, h => h.n)} contas</span></div>
      <div>sessões em 7 dias<b>${week.length}</b><span>${sum(week, h => h.n)} contas</span></div>
      <div>dias seguidos<b>${streak}</b><span>recorde ${best}</span></div>
      <div>tempo treinado<b>${fmtT(tempo)}</b><span>melhor nota ${bestG}</span></div>
    </div>
    <div class="hgrid">
      <div class="card"><h3>atividade · últimas ${WEEKS} semanas</h3><div class="heat">${cells}</div>
        <div class="legend">menos <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> mais</div></div>
      <div class="card"><h3>notas</h3>${graded.length ? `<div class="gbars">${gc.map(x => `<div><b class="gl g-${x.g}">${x.g}</b><span class="track"><i style="width:${x.n / gmax * 100}%"></i></span><em>${x.n}</em></div>`).join('')}</div>` : '<p class="empty">As notas aparecem nas próximas sessões.</p>'}</div>
    </div>
    <div class="card"><h3>sessões</h3>
      <div class="tbl"><table><thead><tr><th>quando</th><th>contas</th><th class="r">acertos</th><th class="r">tempo médio</th><th class="r">nota</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="tacts">${history.length > histMore ? `<button class="lnk" data-h="more">mostrar mais (${history.length - histMore})</button>` : ''}<button class="lnk danger" data-h="clear">apagar histórico</button></div>
    </div>`;
}
histEl.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-h]');
  if (!b) return;
  if (b.dataset.h === 'back') closeHist();
  else if (b.dataset.h === 'more') { histMore += 30; renderHist(); }
  else if (b.dataset.h === 'clear') {
    if (!confirm(`Apagar as ${history.length} sessões do histórico? Isso não pode ser desfeito.`)) return;
    history.splice(0); store.set('sessoes', history); renderAvg(); renderHist(); toast('histórico apagado');
  }
});
avgEl.addEventListener('click', openHist);
function renderDesc() {
  const parts: string[] = [];
  if (cfg.ops.includes('add') || cfg.ops.includes('sub')) {
    parts.push([cfg.ops.includes('add') ? 'soma' : '', cfg.ops.includes('sub') ? 'subtração' : ''].filter(Boolean).join(' e ') + ` com ${cfg.addLen} algarismos`);
  }
  const md = [cfg.ops.includes('mul') ? 'multiplicação' : '', cfg.ops.includes('div') ? 'divisão' : ''].filter(Boolean).join(' e ');
  if (md) parts.push(`${md} ${cfg.level === '2x1' ? 'com 2 algarismos × 1' : 'com 2 algarismos × 2'}`);
  descEl.textContent = 'Contas aleatórias: ' + parts.join(' · ') + '. No final, a sua média de acertos e uma nota.';
  idleScale.innerHTML = scaleHTML(cfgPar());
}

// ---------- fluxo ----------
function play() {
  primed = true;
  clearTimeout(feedbackT);
  set = makeSet(); results = []; qi = 0;
  startQuestion();
}
function startQuestion() {
  phase = 'run';
  left = LIMIT; last = performance.now();
  view('run');
  qnEl.innerHTML = `questão <b>${qi + 1}</b>/${Q}`;
  probEl.innerHTML = fmtHTML(cur());
  msgEl.textContent = ''; msgEl.className = '';
  stage.classList.remove('paused');
  setTyped(''); renderDots(); renderClock(); setPP();
  focus();
  speak(sayP(cur()));
}
function resolve(given: string, timeout = false) {
  if (phase !== 'run') return;
  const p = cur();
  const ok = !timeout && given !== '' && Number(given) === p.answer;
  results.push({ p, given: given || '—', ok, ms: Math.min(LIMIT, LIMIT - left), timeout });
  phase = 'feedback';
  renderDots();
  inp.value = '';
  if (ok) {
    msgEl.textContent = 'certo!'; msgEl.className = 'good';
    void ansEl.offsetWidth; ansEl.classList.add('ok');
  } else {
    ansEl.className = '';
    ansEl.innerHTML = `<span class="eq">=</span>${given ? `<s>${given}</s>` : ''}<span class="fix">${p.answer}</span>`;
    abacus(String(p.answer));
    msgEl.textContent = timeout ? 'tempo esgotado' : given ? 'errado' : 'pulada';
    msgEl.className = '';
    if (given || timeout) voice.errorBeep();
    if (timeout) window.setTimeout(() => speak(`tempo. ${p.answer}`), 250);
  }
  feedbackT = window.setTimeout(next, ok ? 550 : 1500);
}
function next() {
  qi++;
  if (qi >= Q) finish(); else startQuestion();
}
function pause() {
  if (phase !== 'run') return;
  phase = 'pause';
  stage.classList.add('paused');
  document.body.classList.remove('running');
  hush(); setPP(); inp.blur();
}
function resume() {
  if (phase !== 'pause') return;
  phase = 'run'; last = performance.now();
  stage.classList.remove('paused');
  document.body.classList.add('running');
  setPP(); focus();
  speak(sayP(cur()));
}
const skip = () => { if (phase === 'run') resolve(''); };
function stopSession() {
  if (phase === 'idle') return;
  clearTimeout(feedbackT); hush();
  phase = 'idle';
  view('idle');
  toast('sessão encerrada');
}
function finish() {
  phase = 'done';
  hush();
  const ok = results.filter(r => r.ok).length;
  const ms = results.reduce((s, r) => s + r.ms, 0) / results.length;
  const nota = grade(results, ms);
  history.push({ d: new Date().toISOString(), ok, n: Q, ms, g: nota.g, ops: [...cfg.ops], a: cfg.addLen, l: cfg.level, to: results.filter(r => r.timeout).length });
  if (history.length > 500) history.splice(0, history.length - 500);
  store.set('sessoes', history);
  renderAvg();
  renderResults(ok, ms, nota);
  view('res');
  speak(`Fim da sessão. ${ok} de ${Q}. Média de ${Math.round(ok / Q * 100)} por cento. Nota ${nota.g.split('').join(' ')}.`);
}
function renderResults(ok: number, avgMs: number, nota: ReturnType<typeof grade>) {
  const pct = Math.round((ok / Q) * 100);
  const okRes = results.filter(r => r.ok);
  const fastest = okRes.length ? Math.min(...okRes.map(r => r.ms)) / 1000 : 0;
  const timeouts = results.filter(r => r.timeout).length;
  const allPct = Math.round(history.reduce((s, h) => s + h.ok / h.n, 0) / history.length * 100);
  const today = new Date().toDateString();
  const todays = history.filter(h => new Date(h.d).toDateString() === today);
  const todayPct = Math.round(todays.reduce((s, h) => s + h.ok / h.n, 0) / todays.length * 100);
  const prevBest = Math.max(0, ...history.slice(0, -1).map(h => h.ok));
  const recent = history.slice(-14);
  const list = results.map((r, i) => `<div class="${r.ok ? 'ok' : 'x'}"><span class="n">${i + 1}</span><span class="c">${fmt(r.p)} = <b>${r.p.answer}</b>${r.ok ? '' : ` <em>(${r.timeout ? 'tempo' : r.given})</em>`}</span><span class="t">${(r.ms / 1000).toFixed(1)}s</span></div>`).join('');
  resEl.innerHTML = `
    <div class="rtop">
      <div class="big">média de acertos<b>${pct}%</b><span>${ok} de ${Q} questões</span></div>
      <div class="grade g-${nota.g}" title="${nota.what}">nota<b>${nota.g}</b><span>${nota.what}</span></div>
      <div class="row">
        <div>tempo médio<b>${(avgMs / 1000).toFixed(1)}s</b></div>
        <div>mais rápida<b>${okRes.length ? fastest.toFixed(1) + 's' : '—'}</b></div>
        <div>tempo esgotado<b>${timeouts}</b></div>
        <div>melhor sessão<b>${Math.max(prevBest, ok)}/${Q}${ok > prevBest && history.length > 1 ? ' novo!' : ''}</b></div>
      </div>
    </div>
    <div class="scale" aria-label="escala de notas desta sessão">${scaleHTML(results.reduce((t, r) => t + par(r.p), 0) / results.length, nota.g)}</div>
    <div class="list">${list}</div>
    <div class="hist">
      <div>
        <h2>média geral: ${allPct}% em ${history.length} ${history.length === 1 ? 'sessão' : 'sessões'}</h2>
        <p>hoje: ${todays.length} ${todays.length === 1 ? 'sessão' : 'sessões'}, média de ${todayPct}%</p>
      </div>
      <div class="spark" title="últimas sessões">${recent.map((h, i) => `<i class="${i === recent.length - 1 ? 'last' : ''}" style="height:${Math.max(4, (h.ok / h.n) * 66)}px" title="${h.ok}/${h.n}"></i>`).join('')}</div>
    </div>
    <div class="acts"><button id="again">${ICON.play}jogar de novo</button><button id="seeHist">ver histórico</button></div>`;
  $('#again').addEventListener('click', play);
  $('#seeHist').addEventListener('click', openHist);
}

// relógio: desconta só enquanto a questão está ativa (não na pausa nem no retorno)
window.setInterval(() => {
  const now = performance.now();
  if (phase === 'run') {
    left -= now - last;
    renderClock();
    if (left <= 0) { left = 0; renderClock(); resolve(inp.value.replace(/\D/g, ''), true); }
  }
  last = now;
}, 100);

// ---------- opções ----------
function syncCfg() {
  nav.querySelectorAll<HTMLButtonElement>('[data-op]').forEach(b => { const on = cfg.ops.includes(b.dataset.op as Op); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  nav.querySelectorAll<HTMLButtonElement>('[data-v]').forEach(b => { const on = cfg.level === b.dataset.v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  nav.querySelectorAll<HTMLButtonElement>('[data-a]').forEach(b => { const on = String(cfg.addLen) === b.dataset.a; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  nav.querySelectorAll<HTMLButtonElement>('[data-t]').forEach(b => { const on = Boolean(cfg[b.dataset.t as 'speak' | 'listen']); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  renderDesc();
}
nav.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  primed = true;
  if (b.dataset.op) {
    const op = b.dataset.op as Op;
    if (cfg.ops.includes(op)) { if (cfg.ops.length > 1) cfg.ops = cfg.ops.filter(o => o !== op); else toast('deixe pelo menos uma operação'); }
    else cfg.ops = [...cfg.ops, op];
  } else if (b.dataset.v) cfg.level = b.dataset.v as Level;
  else if (b.dataset.a) cfg.addLen = Number(b.dataset.a) as AddLen;
  else if (b.dataset.t === 'listen') { mic.toggle(); return; }
  else if (b.dataset.t === 'speak') {
    voice.resetWarn(); cfg.speak = !cfg.speak;
    toast(cfg.speak ? 'leitura ligada' : 'leitura desligada');
    if (cfg.speak) speak('leitura ligada'); else hush();
  }
  saveCfg(); syncCfg();
});

// ---------- controles ----------
function focus() { if (phase === 'run') inp.focus({ preventScroll: true }); }
$('#playBig').addEventListener('click', play);
ppBtn.addEventListener('click', () => (phase === 'pause' ? resume() : pause()));
$('#skip').addEventListener('click', skip);
$('#stop').addEventListener('click', stopSession);
stage.addEventListener('click', () => { if (phase === 'pause') resume(); else focus(); });
inp.addEventListener('focus', () => stage.classList.remove('blur'));
inp.addEventListener('blur', () => { if (phase === 'run') stage.classList.add('blur'); });
for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => { primed = true; if (cfg.speak) voice.keepAwake(); });

inp.addEventListener('input', () => {
  if (phase !== 'run') { inp.value = ''; return; }
  const v = inp.value.replace(/\D/g, '').slice(0, 9);
  setTyped(v);
  if (v === String(cur().answer)) resolve(v);
});

document.addEventListener('keydown', e => {
  const k = e.key;
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'm') { e.preventDefault(); mic.toggle(); return; }
  if (!histEl.hidden) { if (k === 'Escape' || k.toLowerCase() === 'h') { e.preventDefault(); closeHist(); } return; }
  if (k.toLowerCase() === 'h' && (phase === 'idle' || phase === 'done') && !e.ctrlKey && !e.metaKey) { e.preventDefault(); openHist(); return; }
  if (k === 'Tab') { e.preventDefault(); play(); return; }
  if (phase === 'idle' || phase === 'done') {
    if (k === 'Enter' || k === ' ') { e.preventDefault(); play(); }
    return;
  }
  if (k === 'Escape') { e.preventDefault(); if (phase === 'run') pause(); else resume(); return; }
  if (phase === 'pause') { if (k === 'Enter' || k === ' ') { e.preventDefault(); resume(); } return; }
  if (phase !== 'run') return;
  if (document.activeElement !== inp && /^\d$/.test(k)) focus();
  if (k === 'Enter' || k === ' ') { e.preventDefault(); const v = inp.value.replace(/\D/g, ''); if (v) resolve(v); }
});
document.addEventListener('mousemove', () => { if (phase === 'run') document.body.classList.remove('running'); });
inp.addEventListener('keydown', () => { if (phase === 'run') document.body.classList.add('running'); });

// ---------- início ----------
syncCfg(); renderAvg(); setPP(); view('idle');
if (cfg.listen) mic.start();
