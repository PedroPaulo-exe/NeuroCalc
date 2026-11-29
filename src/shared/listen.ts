// Reconhecimento de voz (pt-BR): números falados e comandos.
import { $ } from './dom';
import { toast } from './toast';

export const strip = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const WORDS: Record<string, number> = {
  zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
  dez: 10, onze: 11, doze: 12, treze: 13, catorze: 14, quatorze: 14, quinze: 15, dezesseis: 16, dezasseis: 16,
  dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, cincoenta: 50,
  sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100, cento: 100, duzentos: 200, duzentas: 200,
  trezentos: 300, quatrocentos: 400, quinhentos: 500, seiscentos: 600, setecentos: 700, oitocentos: 800, novecentos: 900,
};

/** "cinquenta e sete", "57" ou "1.234" → número; null se não houver número */
export function parseNum(raw: string): number | null {
  const t = strip(raw);
  const m = t.replace(/(\d)[.\s](?=\d{3}\b)/g, '$1').match(/\d+/);
  if (m) return Number(m[0]);
  let total = 0, part = 0, hit = false;
  for (const w of t.split(/[\s-]+/)) {
    if (w === 'e' || !w) continue;
    if (w === 'mil') { part = (part || 1) * 1000; total += part; part = 0; hit = true; continue; }
    if (w in WORDS) { part += WORDS[w]; hit = true; } else if (hit) break;
  }
  return hit ? total + part : null;
}

// Tipos mínimos da Web Speech API (ainda não está no lib.dom do TypeScript)
interface SRResult { isFinal: boolean; 0: { transcript: string } }
interface SREvent { resultIndex: number; results: ArrayLike<SRResult> }
interface SRInstance {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  onresult: ((e: SREvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void;
}
type SRCtor = new () => SRInstance;

/** Liga o microfone à página. Usa #mic e #micTxt para mostrar o que foi ouvido. */
export function createMic(o: {
  isOn(): boolean;
  setOn(on: boolean): void;
  onText(text: string, final: boolean): void;
  /** em pausa, só as frases completas chegam aqui (ex.: "repetir" na tela de resultado) */
  onCommand?(text: string): void;
}) {
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
  const micEl = $('#mic'), micTxt = $('#micTxt');
  const micLbl = micEl.children[1] as HTMLElement;
  let rec: SRInstance | null = null;
  let paused = false, live = false, fileWarned = false;
  let sleeping = false;   // dormindo: microfone parado de verdade, ignora tudo até resume()
  let forceAlive = false; // em pausa, mas religando sempre (janela curta de comandos)
  // live = o navegador está ouvindo agora. Cada rec.start() pode mostrar o pedido de permissão
  // (sempre, quando a página é aberta como arquivo), então só religamos quando é preciso.
  let pauseLabel = '';
  const setLabel = () => { micLbl.textContent = paused ? pauseLabel : 'ouvindo'; micEl.classList.toggle('paused', paused); };
  // aberto como arquivo, cada religada pede permissão: em pausa, não religa sozinho
  const restartWhilePaused = location.protocol !== 'file:';
  const keepListening = () => !paused || forceAlive || (restartWhilePaused && !!o.onCommand);

  function start() {
    if (!SR) { toast('Reconhecimento de voz não disponível neste navegador. Use o Chrome ou o Edge.'); o.setOn(false); return; }
    if (!rec) {
      const r = rec = new SR();
      r.lang = 'pt-BR'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
      r.onresult = e => {
        if (sleeping) return;
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const text = String(e.results[i][0].transcript), final = Boolean(e.results[i].isFinal);
          if (paused) { // em pausa: só comandos, nada de respostas
            if (!o.onCommand) continue;
            micTxt.textContent = '“' + text.trim() + '”';
            if (final) o.onCommand(text);
            continue;
          }
          micTxt.textContent = '“' + text.trim() + '”';
          o.onText(text, final);
        }
      };
      r.onerror = e => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') {
          o.setOn(false); micEl.hidden = true;
          toast('O microfone foi bloqueado. Permita o acesso ao microfone nas configurações do site e tente de novo.');
        }
      };
      // o Chrome encerra o reconhecimento depois de um silêncio: religa enquanto estiver ligado e não pausado
      r.onstart = () => { live = true; };
      r.onend = () => {
        live = false;
        if (!o.isOn()) { micEl.hidden = true; return; }
        if (!sleeping && keepListening()) setTimeout(listen, 250);
      };
    }
    if (location.protocol === 'file:' && !fileWarned) {
      fileWarned = true;
      toast('Aberto como arquivo, o navegador pede o microfone toda vez. Use o site ou "npm run serve" para ele lembrar a permissão.');
    }
    o.setOn(true); paused = false; sleeping = false; forceAlive = false; setLabel();
    micEl.hidden = false; micTxt.textContent = '';
    listen();
  }
  function listen() {
    if (!rec || live || !o.isOn() || sleeping || !keepListening()) return;
    try { rec.start(); live = true; } catch { /* já ativo */ }
  }
  function stop() {
    o.setOn(false); paused = false; sleeping = false; forceAlive = false; micEl.hidden = true;
    try { rec?.stop(); } catch { /* ok */ }
  }
  /**
   * Fora do jogo (ex.: tela de resultado): ignora respostas e só aceita comandos (onCommand).
   * alive = true religa o microfone sempre que o navegador desligar (use só por pouco tempo:
   * aberto como arquivo, cada religada pede permissão).
   */
  function pause(label = 'microfone em pausa', alive = false) {
    pauseLabel = label;
    if (!o.isOn()) return;
    paused = true; sleeping = false; forceAlive = alive; setLabel(); micTxt.textContent = '';
    listen();
  }
  /** para o microfone de verdade até resume(): não ouve nada e não pede permissão */
  function sleep(label = 'microfone em pausa') {
    pauseLabel = label;
    if (!o.isOn()) return;
    paused = true; sleeping = true; forceAlive = false; setLabel(); micTxt.textContent = '';
    try { rec?.stop(); } catch { /* ok */ }
  }
  /** troca o texto mostrado em pausa (ex.: contagem regressiva) */
  function label(text: string) { pauseLabel = text; if (paused) setLabel(); }
  /** volta a usar a voz; religa o microfone se ele tiver sido desligado durante a pausa */
  function resume() {
    if (!o.isOn() || !paused) return;
    paused = false; sleeping = false; forceAlive = false; setLabel(); micTxt.textContent = '';
    listen();
  }
  return { start, stop, pause, sleep, label, resume, toggle: () => (o.isOn() ? stop() : start()) };
}
