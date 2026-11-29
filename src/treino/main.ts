// NeuroCalc — treino livre: contas sem parar, por tempo ou por quantidade, com meta diária.
import { createAbacus } from '../shared/abacus';
import { $ } from '../shared/dom';
import { createMic, parseNum, strip } from '../shared/listen';
import { OPS, type Op, type Problem, dayKey, fmt, fmtHTML, ri, sayP, sum } from '../shared/math';
import { GRADES, NONE, rank } from '../shared/grades';
import { createSpeaker } from '../shared/speech';
import { store } from '../shared/store';
import { toast } from '../shared/toast';

interface Config {
  ops: Op[]; digits: number; terms: number;
  lenType: 'time' | 'count'; time: number; count: number;
  speak: boolean; listen: boolean; sound: boolean; goal: number;
}
interface Entry { p: Problem; ok: boolean; ms: number; given: string }
interface Day { n: number; ok: number }

const NAME: Record<Op, string> = { add: 'soma', sub: 'subtração', mul: 'multiplicação', div: 'divisão' };
const SYM_OP: Record<Op, string> = { add: '+', sub: '−', mul: '×', div: '÷' };

const defaults: Config = { ops: ['add'], digits: 2, terms: 2, lenType: 'time', time: 60, count: 25, speak: true, listen: false, sound: true, goal: 50 };
const stored = store.get<Partial<Config> & { mode?: string }>('cfg', {});
const cfg: Config = { ...defaults, ...stored };
// versões antigas guardavam uma operação só em "mode" ('mix' = todas)
if (!Array.isArray(stored.ops) || !stored.ops.length) {
  cfg.ops = stored.mode === 'mix' ? [...OPS] : OPS.includes(stored.mode as Op) ? [stored.mode as Op] : ['add'];
}
cfg.ops = OPS.filter(o => cfg.ops.includes(o)); // sem repetição, sempre na mesma ordem
Reflect.deleteProperty(cfg, 'mode');
const saveCfg = () => store.set('cfg', cfg);

/** "soma e subtração", "todas as operações"… */
const opsName = (ops: Op[]) => {
  if (ops.length === OPS.length) return 'todas as operações';
  const n = ops.map(o => NAME[o]);
  return n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} e ${n[n.length - 1]}`;
};
const opsSym = (ops: Op[]) => ops.map(o => SYM_OP[o]).join(' ');

// ---------- contas ----------
const lo = (n: number) => (n === 1 ? 1 : 10 ** (n - 1));
const hi = (n: number) => 10 ** n - 1;
const num = (n: number) => ri(lo(n), hi(n));

function make(op: Op): Problem {
  const n = cfg.digits;
  if (op === 'add') {
    const t = Array.from({ length: cfg.terms }, () => num(n));
    return { op, terms: t, answer: sum(t) };
  }
  if (op === 'sub') {
    if (cfg.terms === 2) {
      let a = num(n), b = num(n);
      for (let i = 0; a === b && i < 20; i++) b = num(n);
      if (b > a) [a, b] = [b, a];
      return { op, terms: [a, b], answer: a - b };
    }
    const rest = Array.from({ length: cfg.terms - 1 }, () => num(n));
    const r = num(n);
    return { op, terms: [r + sum(rest), ...rest], answer: r };
  }
  if (op === 'mul') {
    const a = n === 1 ? ri(2, 9) : num(n);
    const b = n <= 2 ? ri(2, 9) : ri(11, 99);
    return { op, terms: [a, b], answer: a * b };
  }
  for (let i = 0; i < 200; i++) {
    const d = n <= 2 ? ri(2, 9) : ri(11, 99);
    const qmin = Math.max(2, Math.ceil(lo(n) / d));
    const qmax = Math.floor(hi(n) / d);
    if (qmax < qmin) continue;
    const q = ri(qmin, qmax);
    return { op, terms: [d * q, d], answer: q };
  }
  return { op, terms: [8, 2], answer: 4 };
}
const pickOp = (): Op => cfg.ops[ri(0, cfg.ops.length - 1)];
const fresh = () => make(pickOp());

// ---------- níveis e pontuação ----------
// tempo de um mestre por conta (s), já contando digitar a resposta
function parOf(op: Op, digits: number, terms: number): number {
  const i = Math.min(3, Math.max(1, digits)) - 1;
  if (op === 'add' || op === 'sub') return [1.5, 2, 3][i] * (terms - 1);
  if (op === 'mul') return [1.5, 2.5, 7][i];
  return [1.5, 3, 5][i];
}
/** tempo de mestre médio para as operações escolhidas */
const parFor = (ops: Op[], digits: number, terms: number) => sum(ops.map(o => parOf(o, digits, terms))) / ops.length;
/** pontuação no ritmo de um mestre, com 100% de acertos */
const MASTER = 600;
/** contas por minuto × tempo de mestre: compara modos e níveis diferentes na mesma escala */
const scoreOf = (cpm: number, acc: number, par: number) => Math.round((cpm * par * 10 * acc) / 100);
const gradeOf = (score: number, acc: number) => GRADES.find(t => score >= MASTER / t.x && acc >= t.acc) ?? NONE;
function nextGrade(g: string) {
  const i = GRADES.findIndex(t => t.g === g);
  if (i === 0) return null;
  return i < 0 ? GRADES[GRADES.length - 1] : GRADES[i - 1];
}
interface Level { score: number; cpm: number; acc: number; g: string; tests: number; terms: number }
const levels = store.get<Record<string, Level>>('niveis', {});
const levelKey = (ops: Op[], d: number) => `${ops.join('+')}|${d}`;
for (const k of Object.keys(levels)) { // "mix" das versões antigas = todas as operações
  if (k.startsWith('mix|')) { levels[`${OPS.join('+')}|${k.slice(4)}`] ??= levels[k]; delete levels[k]; store.set('niveis', levels); }
}

/** tabela: quanto é preciso, nas opções atuais, para cada nível */
const fmt1 = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
function levelTableHTML(score?: number, g?: string) {
  const par = parFor(cfg.ops, cfg.digits, cfg.terms);
  const rows = GRADES.map(t => {
    const need = Math.ceil(MASTER / t.x);
    const cpm = need / (par * 10); // contas certas por minuto, com 100% de acerto
    return `<tr class="${g === t.g ? 'on' : ''}"><td><b class="gl g-${t.g}">${t.g}</b> <span class="dim">${t.what}</span></td>`
      + `<td class="r">${need}</td><td class="r">${fmt1(cpm)}</td><td class="r">${fmt1(60 / cpm)} s</td><td class="r">${t.acc}%</td></tr>`;
  }).join('');
  const low = Math.ceil(MASTER / GRADES[GRADES.length - 1].x);
  return `<div class="lvwrap"><table class="lvt"><thead><tr><th>nível</th><th class="r">pontos</th><th class="r">contas por minuto</th><th class="r">tempo por conta</th><th class="r">acertos mín.</th></tr></thead>
    <tbody>${rows}<tr class="${g === 'D' ? 'on' : ''}"><td><b class="gl g-D">D</b> <span class="dim">continue treinando</span></td><td class="r">&lt; ${low}</td><td class="r" colspan="3"><span class="dim">abaixo disso</span></td></tr></tbody></table></div>
    <p class="lvnote">${opsName(cfg.ops)} · ${cfg.digits} alg.${showTerms() ? ` · ${cfg.terms} parcelas` : ''}. Velocidade com 100% de acerto: errando, a pontuação cai na mesma proporção`
    + ` (com 90% de acerto, precisa ir cerca de 11% mais rápido).${score !== undefined ? ` Sua pontuação: <b>${score}</b>.` : ''}</p>`;
}

// ---------- elementos e estado ----------
const probEl = $('#prob'), ansEl = $('#ans'), nextEl = $('#next'), liveEl = $('#live');
const inp = $<HTMLInputElement>('#inp'), stage = $('#stage'), testEl = $('#test'), resEl = $('#res');
const todayEl = $('#today'), nav = $('#cfg');

let queue: Problem[] = [];
let cur: Problem = fresh();
let entries: Entry[] = [];
let running = false, finished = false, locked = false, primed = false;
let t0 = 0, tEnd = 0, pStart = 0, timer = 0, lockTimer = 0;

const abacus = createAbacus($('#abaco'));

// ---------- meta diária ----------
const days = store.get<Record<string, Day>>('days', {});
const todayDay = (): Day => days[dayKey(new Date())] || { n: 0, ok: 0 };
function tally(ok: boolean) {
  const k = dayKey(new Date());
  const d = days[k] || { n: 0, ok: 0 };
  d.n++; if (ok) d.ok++;
  days[k] = d;
  store.set('days', days);
  renderToday();
}
function streak(): number {
  const d = new Date();
  if (!days[dayKey(d)]?.n) d.setDate(d.getDate() - 1);
  let s = 0;
  while (days[dayKey(d)]?.n) { s++; d.setDate(d.getDate() - 1); }
  return s;
}
function renderToday() {
  const t = todayDay(), s = streak();
  const pct = Math.min(100, (t.ok / cfg.goal) * 100);
  todayEl.innerHTML = `hoje <b>${t.ok}</b>/${cfg.goal} <span class="meter"><i style="width:${pct}%"></i></span> sequência <b>${s}</b> ${s === 1 ? 'dia' : 'dias'}`;
}
todayEl.addEventListener('click', () => {
  const goals = [25, 50, 100, 200];
  cfg.goal = goals[(goals.indexOf(cfg.goal) + 1) % goals.length];
  saveCfg(); renderToday(); toast(`meta diária: ${cfg.goal} acertos`); focus();
});

// ---------- voz ----------
const voice = createSpeaker();
function speak(text: string, force = false) {
  if ((!cfg.speak && !force) || !primed) return;
  voice.say(text);
}

const OP_WORDS: Record<Op, RegExp> = { add: /\b(soma|somar|adicao)\b/, sub: /subtra/, mul: /multiplica/, div: /divis|dividir/ };
const RESTART = /repet|reinici|recomec|novo teste|comecar|de novo|jogar/;
function command(raw: string): boolean {
  const t = strip(raw);
  const setOps = (ops: Op[]) => { cfg.ops = ops; saveCfg(); syncCfg(); restart(); toast(opsName(ops)); };
  if (/\b(parar|desligar|pare)\b/.test(t)) { mic.stop(); toast('microfone desligado'); return true; }
  if (/proxim|pular|passa/.test(t)) { if (!finished) skip(); else replay(); return true; }
  if (RESTART.test(t)) { replay(); return true; }
  if (/\b(ler|leia|le)\b|outra vez/.test(t)) { speak(sayP(cur), true); return true; }
  if (/aleat|mistur|\btodas\b/.test(t)) { setOps([...OPS]); return true; }
  // pode falar mais de uma: "soma e subtração"
  const said = OPS.filter(o => OP_WORDS[o].test(t));
  if (said.length) { setOps(said); return true; }
  const dg = t.match(/\b(um|1|dois|2|tres|3) algarismos?\b/);
  if (dg) { cfg.digits = ({ um: 1, dois: 2, tres: 3 } as Record<string, number>)[dg[1]] || Number(dg[1]); saveCfg(); syncCfg(); restart(); toast(`${cfg.digits} algarismo${cfg.digits > 1 ? 's' : ''}`); return true; }
  if (/\btempo\b/.test(t)) { cfg.lenType = 'time'; saveCfg(); syncCfg(); restart(); return true; }
  if (/\bcontas\b/.test(t)) { cfg.lenType = 'count'; saveCfg(); syncCfg(); restart(); return true; }
  return false;
}

let consumed = false;
function onVoice(text: string, final: boolean) {
  if (consumed) { if (final) consumed = false; return; }
  if (voice.isSpeaking()) return;
  if (final && command(text)) return;
  if (finished || locked) return;
  const n = parseNum(text);
  if (n === null) return;
  if (n === cur.answer) {
    if (!running) start();
    setTyped(String(n));
    answer(String(n));
    if (!final) consumed = true;
  } else if (final) {
    if (!running) start();
    answer(String(n));
  }
}
const mic = createMic({
  isOn: () => cfg.listen,
  setOn: on => { cfg.listen = on; saveCfg(); syncCfg(); },
  onText: onVoice,
  // na tela de resultado: só "reiniciar" (e parecidos), durante a janela de voz.
  // Não espera a leitura do resultado terminar: ela não contém essas palavras.
  onCommand: text => { if (finished && winT && RESTART.test(strip(text))) replay(); },
});

// ---------- fluxo ----------
const elapsed = () => (running ? performance.now() - t0 : finished ? tEnd - t0 : 0);
function updateLive() {
  const ok = entries.filter(e => e.ok).length, bad = entries.length - ok;
  const main = cfg.lenType === 'time'
    ? String(Math.max(0, Math.ceil(cfg.time - elapsed() / 1000)))
    : `${entries.length}/${cfg.count}`;
  liveEl.innerHTML = `<b>${main}</b>` + (running ? `<span>acertos ${ok} · erros ${bad}</span>` : `<span>${opsName(cfg.ops)} · ${cfg.digits} alg.${showTerms() ? ' · ' + cfg.terms + ' parcelas' : ''} · ${levels[levelKey(cfg.ops, cfg.digits)] ? 'nível ' + levels[levelKey(cfg.ops, cfg.digits)].g : 'nível novo'} — comece a digitar</span>`);
}
function setTyped(v: string) {
  inp.value = v;
  const want = String(cur.answer);
  ansEl.className = v.length >= want.length && v !== want ? 'bad' : '';
  ansEl.innerHTML = `<span class="eq">=</span>${v}<span class="caret"></span>`;
  abacus(v);
}
function show() {
  probEl.innerHTML = fmtHTML(cur);
  nextEl.textContent = queue.slice(0, 2).map(fmt).join('     ');
  setTyped('');
  pStart = performance.now();
}
function advance() {
  if (finished) return;
  cur = queue.shift() || fresh();
  queue.push(fresh());
  show();
  speak(sayP(cur));
}
function start() {
  running = true; t0 = performance.now(); pStart = t0;
  document.body.classList.add('typing');
  clearInterval(timer);
  timer = window.setInterval(() => {
    updateLive();
    if (cfg.lenType === 'time' && elapsed() >= cfg.time * 1000) finish();
  }, 100);
}
function answer(given: string) {
  if (finished || locked) return;
  if (!running) start();
  const ok = given !== '' && Number(given) === cur.answer;
  entries.push({ p: cur, ok, ms: performance.now() - pStart, given: given || '—' });
  tally(ok);
  if (cfg.sound && ok) voice.okBeep();
  else if (cfg.sound && given) voice.errorBeep(); // pular (esc) não apita
  if (ok) {
    advance();
    void ansEl.offsetWidth;
    ansEl.classList.add('ok');
  } else {
    locked = true;
    ansEl.className = '';
    ansEl.innerHTML = `<span class="eq">=</span>${given ? `<s>${given}</s>` : ''}<span class="fix">${cur.answer}</span>`;
    abacus(String(cur.answer));
    inp.value = '';
    lockTimer = window.setTimeout(() => { locked = false; advance(); }, 900);
  }
  updateLive();
  if (cfg.lenType === 'count' && entries.length >= cfg.count) finish();
}
const skip = () => { if (!finished && !locked) answer(''); };

function restart() {
  closeVoiceWindow();
  mic.resume();
  clearInterval(timer); clearTimeout(lockTimer);
  running = false; finished = false; locked = false; consumed = false; entries = [];
  queue = [fresh(), fresh(), fresh()];
  cur = fresh();
  resEl.hidden = true; testEl.hidden = false;
  document.body.classList.remove('typing');
  show(); updateLive(); focus();
  speak(sayP(cur));
}

/** reinício pedido por você (tab, botão, enter, voz): com o sinal sonoro */
function replay() {
  if (cfg.sound) voice.restartBeep();
  restart();
}

// ---------- janela de voz na tela de resultado ----------
// Por VOICE_WINDOW segundos o microfone fica ouvindo (religa se o navegador desligar) e
// "reiniciar" recomeça o teste. Depois ele dorme até o próximo teste: assim não fica
// religando à toa nem pedindo permissão de novo.
const VOICE_WINDOW = 15;
let winT = 0, winEnd = 0;
function openVoiceWindow() {
  closeVoiceWindow();
  if (!cfg.listen) return;
  winEnd = performance.now() + VOICE_WINDOW * 1000;
  mic.pause(`diga “reiniciar” · ${VOICE_WINDOW}s`, true);
  winT = window.setInterval(tickVoiceWindow, 200);
  tickVoiceWindow();
}
function tickVoiceWindow() {
  const left = Math.max(0, Math.ceil((winEnd - performance.now()) / 1000));
  const el = document.getElementById('voiceWin');
  if (left <= 0) {
    closeVoiceWindow();
    mic.sleep('microfone em pausa até o próximo teste');
    if (el) { el.classList.add('off'); el.innerHTML = 'tempo para falar encerrado · aperte <kbd>tab</kbd> para jogar de novo'; }
    return;
  }
  mic.label(`diga “reiniciar” · ${left}s`);
  if (el) {
    el.hidden = false;
    el.innerHTML = `<i class="dot"></i>diga <b>“reiniciar”</b> para jogar de novo<span class="secs">${left}s</span>`
      + `<span class="wbar"><i style="width:${((winEnd - performance.now()) / (VOICE_WINDOW * 1000)) * 100}%"></i></span>`;
  }
}
function closeVoiceWindow() { clearInterval(winT); winT = 0; }

function finish() {
  if (finished) return;
  finished = true; running = false; tEnd = performance.now();
  clearInterval(timer); clearTimeout(lockTimer); locked = false;
  document.body.classList.remove('typing');
  inp.blur();
  renderResults();
  openVoiceWindow();
}

function renderResults() {
  const n = entries.length;
  const good = entries.filter(e => e.ok);
  const ok = good.length;
  const secs = cfg.lenType === 'time' ? cfg.time : Math.max(1, (tEnd - t0) / 1000);
  const cpm = ok / (secs / 60);
  const acc = n ? Math.round((ok / n) * 100) : 0;
  const avg = ok ? sum(good.map(e => e.ms)) / ok / 1000 : 0;
  const fastest = ok ? Math.min(...good.map(e => e.ms)) / 1000 : 0;
  const len = cfg.lenType === 'time' ? `${cfg.time}s` : `${cfg.count} contas`;

  // pontuação e nível
  const score = n ? scoreOf(cpm, acc, parFor(cfg.ops, cfg.digits, cfg.terms)) : 0;
  const gr = n ? gradeOf(score, acc) : NONE;
  const key = levelKey(cfg.ops, cfg.digits);
  const prev = levels[key];
  const isBest = n > 0 && score > 0 && (!prev || rank(gr.g) > rank(prev.g) || (rank(gr.g) === rank(prev.g) && score > prev.score));
  if (n > 0) {
    const tests = (prev?.tests ?? 0) + 1;
    levels[key] = isBest || !prev ? { score, cpm, acc, g: gr.g, tests, terms: cfg.terms } : { ...prev, tests };
    store.set('niveis', levels);
  }

  // próximo nível
  const nx = nextGrade(gr.g);
  let nextHTML = '<p>Você chegou ao nível máximo neste modo. Tente mais algarismos!</p>';
  if (nx) {
    const need = Math.ceil(MASTER / nx.x);
    const parts: string[] = [];
    if (score < need) parts.push(`faltam <b>${need - score}</b> pontos`);
    if (acc < nx.acc) parts.push(`precisão de <b>${nx.acc}%</b> (agora ${acc}%)`);
    nextHTML = `<div class="nexthd"><span>próximo nível <b class="gl g-${nx.g}">${nx.g}</b> · ${nx.what}</span><span>${need} pts · ${nx.acc}%+</span></div>
      <div class="meter"><i style="width:${Math.min(100, (score / need) * 100)}%"></i></div>
      <p>${parts.join(' e ')}</p>`;
  }

  // gráfico de tempo por conta
  const maxMs = Math.max(1, ...entries.map(e => e.ms));
  const bars = entries.map(e => `<i class="${e.ok ? '' : 'x'}" style="height:${Math.max(2, (e.ms / maxMs) * 100)}%" title="${fmt(e.p)} = ${e.p.answer} · ${(e.ms / 1000).toFixed(1)}s"></i>`).join('');
  const misses = entries.filter(e => !e.ok);

  // meta do dia e semana
  const t = todayDay(), s = streak();
  const wd = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const ref = new Date();
  const wkDays: { label: string; v: number; today: boolean }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(ref); d.setDate(ref.getDate() - i);
    wkDays.push({ label: wd[d.getDay()], v: days[dayKey(d)]?.ok || 0, today: i === 0 });
  }
  const wmax = Math.max(cfg.goal, ...wkDays.map(d => d.v));
  const week = wkDays.map(d => `<div class="${d.today ? 't' : ''}" title="${d.v} acertos"><i style="height:${Math.max(4, (d.v / wmax) * 52)}px"></i>${d.label}</div>`).join('');

  resEl.innerHTML = `
    <div class="voicewin" id="voiceWin" role="status" hidden></div>
    <div class="hero">
      <div class="badge g-${gr.g}" title="${gr.what}"><span>nível</span><b>${gr.g}</b><em>${gr.what}</em></div>
      <div>
        <div class="score"><span>pontuação</span><b id="scoreN">${score}</b>${isBest ? '<i class="new">novo recorde!</i>' : prev ? `<i>recorde ${prev.score}</i>` : ''}
          <small>${opsName(cfg.ops)} · ${cfg.digits} alg.${showTerms() ? ` · ${cfg.terms} parcelas` : ''} · ${len} — ${MASTER} pontos = ritmo de mestre</small></div>
        <div class="mini">
          <div>cpm<b>${cpm.toFixed(1)}</b></div>
          <div>precisão<b>${acc}%</b></div>
          <div>acertos<b>${ok}/${n}</b></div>
          <div>média<b>${avg.toFixed(2)}s</b></div>
          <div>mais rápida<b>${ok ? fastest.toFixed(2) + 's' : '—'}</b></div>
        </div>
        <div class="next">${nextHTML}</div>
      </div>
    </div>
    <div class="card lvcard">
      <h3><span>quanto preciso para cada nível</span><span>${opsSym(cfg.ops)} · ${cfg.digits} alg.</span></h3>
      ${levelTableHTML(n ? score : undefined, n ? gr.g : undefined)}
    </div>
    <div class="card chartc">
      <h3><span>tempo por conta <em class="dim">· amarelo = certa, vermelho = errada</em></span><span>${(maxMs / 1000).toFixed(1)}s máx.</span></h3>
      <div class="chart" aria-label="tempo por conta">${bars}</div>
      ${misses.length ? `<div class="miss">revise:<ul>${misses.slice(0, 12).map(e => `<li>${fmt(e.p)} = ${e.p.answer} <em>(${e.given})</em></li>`).join('')}</ul></div>` : ''}
    </div>
    <div class="cards">
      <div class="card">
        <h3><span>seus níveis</span><span>${levelsSummary()}</span></h3>
        ${levelsGrid()}
        <p class="tip">clique num nível para treinar nele</p>
      </div>
      <div class="card day">
        <h2>hoje: ${t.ok} de ${cfg.goal} acertos${t.ok >= cfg.goal ? ' — meta cumprida' : ''}</h2>
        <p>sequência de ${s} ${s === 1 ? 'dia' : 'dias'} · ${t.n} contas feitas hoje</p>
        <div class="meter"><i style="width:${Math.min(100, (t.ok / cfg.goal) * 100)}%"></i></div>
        <div class="week">${week}</div>
      </div>
    </div>
    <div class="acts"><button id="again">próximo teste <kbd>tab</kbd></button></div>`;
  testEl.hidden = true; resEl.hidden = false;
  $('#again').addEventListener('click', replay);
  countUp($('#scoreN'), score);
  speak(n ? `Fim. ${score} pontos. Nível ${gr.g.split('').join(' ')}. ${acc} por cento de precisão.` : 'Fim. Nenhuma resposta.');
}

function levelRows(): Op[][] {
  const rows = OPS.map(o => [o]);
  const keys = new Set(rows.map(r => r.join('+')));
  const add = (ops: Op[]) => { const k = ops.join('+'); if (!keys.has(k)) { keys.add(k); rows.push(ops); } };
  for (const k of Object.keys(levels)) add(k.split('|')[0].split('+') as Op[]);
  add(cfg.ops);
  return rows;
}
function levelsGrid() {
  let h = '<div class="levels"><span></span><span class="hd">1 alg.</span><span class="hd">2 alg.</span><span class="hd">3 alg.</span>';
  const curKey = cfg.ops.join('+');
  for (const ops of levelRows()) {
    const m = ops.join('+');
    h += `<span class="lv-name" title="${opsName(ops)}">${ops.length === 1 ? `${SYM_OP[ops[0]]} ${NAME[ops[0]]}` : ops.length === OPS.length ? '+ − × ÷ todas' : opsSym(ops)}</span>`;
    for (const d of [1, 2, 3]) {
      const L = levels[levelKey(ops, d)];
      const cur = m === curKey && d === cfg.digits;
      const tip = L ? `${opsName(ops)} ${d} alg.: nível ${L.g}, recorde ${L.score} pontos (${L.cpm.toFixed(1)} cpm, ${L.acc}%), ${L.tests} ${L.tests === 1 ? 'teste' : 'testes'}` : `${opsName(ops)} ${d} alg.: ainda sem teste`;
      h += `<button class="lv ${L ? 'g-' + L.g : 'empty'}${cur ? ' cur' : ''}" data-m="${m}" data-d="${d}" title="${tip}">`
        + (L ? `<b>${L.g}</b><span>${L.score} pts</span>` : '<b>—</b><span>novo</span>') + '</button>';
    }
  }
  return h + '</div>';
}
function levelsSummary() {
  const all = Object.values(levels);
  if (!all.length) return '';
  const best = all.reduce((b, l) => (rank(l.g) > rank(b) ? l.g : b), 'D');
  return `${all.length} ${all.length === 1 ? 'testado' : 'testados'} · melhor <b class="gl g-${best}">${best}</b>`;
}
function countUp(el: HTMLElement, to: number) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || to <= 0) return;
  const t0 = performance.now(), dur = 700;
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / dur);
    el.textContent = String(Math.round(to * (1 - (1 - k) ** 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
resEl.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-m]');
  if (!b) return;
  cfg.ops = b.dataset.m!.split('+') as Op[]; cfg.digits = Number(b.dataset.d);
  saveCfg(); syncCfg(); replay();
  toast(`${opsName(cfg.ops)} · ${cfg.digits} alg.`);
});

// ---------- opções ----------
const showTerms = () => cfg.ops.includes('add') || cfg.ops.includes('sub');
function syncCfg() {
  nav.querySelectorAll<HTMLElement>('.g').forEach(g => {
    const k = g.dataset.k as keyof Config | 'toggles';
    g.querySelectorAll<HTMLButtonElement>('button').forEach(b => {
      const on = k === 'toggles' ? Boolean(cfg[b.dataset.t as 'speak' | 'listen' | 'sound'])
        : k === 'ops' ? (b.dataset.all ? cfg.ops.length === OPS.length : cfg.ops.includes(b.dataset.op as Op))
        : String(cfg[k as keyof Config]) === b.dataset.v;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  });
  $('#termsG').hidden = $('#termsSep').hidden = !showTerms();
  $('#timeG').hidden = cfg.lenType !== 'time';
  $('#countG').hidden = cfg.lenType !== 'count';
  $('#lvTable').innerHTML = levelTableHTML();
}
nav.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  const g = b.closest<HTMLElement>('.g');
  const k = g?.dataset.k;
  if (!k) return;
  if (k === 'toggles') {
    if (b.dataset.t === 'listen') mic.toggle();
    else if (b.dataset.t === 'sound') {
      cfg.sound = !cfg.sound; saveCfg(); syncCfg();
      toast(cfg.sound ? 'sons de acerto e erro ligados' : 'sons desligados');
      if (cfg.sound) voice.okBeep();
    }
    else {
      primed = true; voice.resetWarn(); cfg.speak = !cfg.speak; saveCfg(); syncCfg();
      if (cfg.speak) { toast('leitura ligada'); speak(sayP(cur)); } else { voice.hush(); toast('leitura desligada'); }
    }
    focus();
    return;
  }
  if (k === 'ops') {
    if (b.dataset.all) cfg.ops = [...OPS];
    else {
      const op = b.dataset.op as Op;
      if (!cfg.ops.includes(op)) cfg.ops = OPS.filter(o => o === op || cfg.ops.includes(o));
      else if (cfg.ops.length > 1) cfg.ops = cfg.ops.filter(o => o !== op);
      else { toast('deixe pelo menos uma operação'); return; }
    }
    saveCfg(); syncCfg(); restart();
    return;
  }
  const v = b.dataset.v!;
  const c = cfg as unknown as Record<string, unknown>;
  c[k] = /^\d+$/.test(v) ? Number(v) : v;
  saveCfg(); syncCfg(); restart();
});

// ---------- controles ----------
function focus() { if (!finished) inp.focus({ preventScroll: true }); }
function prime() {
  if (primed) return;
  primed = true;
  if (!finished && !running) speak(sayP(cur));
}
inp.addEventListener('focus', () => stage.classList.remove('blur'));
inp.addEventListener('blur', () => { if (!finished) stage.classList.add('blur'); });
stage.addEventListener('click', focus);
$('#restart').addEventListener('click', replay);
for (const ev of ['pointerdown', 'click', 'touchend']) document.addEventListener(ev, prime);

inp.addEventListener('input', () => {
  if (finished || locked) { inp.value = ''; return; }
  const v = inp.value.replace(/\D/g, '').slice(0, 9);
  if (v && !running) start();
  setTyped(v);
  if (v === String(cur.answer)) answer(v);
});

document.addEventListener('keydown', e => {
  prime();
  if (e.key === 'Tab') { e.preventDefault(); replay(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'm') { e.preventDefault(); mic.toggle(); return; }
  if (finished) { if (e.key === 'Enter') { e.preventDefault(); replay(); } return; }
  if (document.activeElement !== inp && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag !== 'BUTTON' || /\d/.test(e.key)) focus();
  }
  if (document.activeElement === inp) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (inp.value) answer(inp.value.replace(/\D/g, '')); }
    else if (e.key === 'Escape') { e.preventDefault(); skip(); }
  }
});
document.addEventListener('mousemove', () => {
  if (running) document.body.classList.remove('typing');
});
inp.addEventListener('keydown', () => { if (running) document.body.classList.add('typing'); });

// ---------- início ----------
syncCfg();
renderToday();
restart();
if (cfg.listen) mic.start();
