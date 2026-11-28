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
  onend: (() => void) | null;
  start(): void; stop(): void;
}
type SRCtor = new () => SRInstance;

/** Liga o microfone à página. Usa #mic e #micTxt para mostrar o que foi ouvido. */
export function createMic(o: {
  isOn(): boolean;
  setOn(on: boolean): void;
  onText(text: string, final: boolean): void;
}) {
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
  const micEl = $('#mic'), micTxt = $('#micTxt');
  let rec: SRInstance | null = null;

  function start() {
    if (!SR) { toast('Reconhecimento de voz não disponível neste navegador. Use o Chrome ou o Edge.'); o.setOn(false); return; }
    if (!rec) {
      const r = rec = new SR();
      r.lang = 'pt-BR'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
      r.onresult = e => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const text = String(e.results[i][0].transcript);
          micTxt.textContent = '“' + text.trim() + '”';
          o.onText(text, Boolean(e.results[i].isFinal));
        }
      };
      r.onerror = e => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') {
          o.setOn(false); micEl.hidden = true;
          toast('O microfone foi bloqueado. Permita o acesso ao microfone nas configurações do site e tente de novo.');
        }
      };
      // o Chrome encerra o reconhecimento depois de um silêncio: religa enquanto estiver ligado
      r.onend = () => { if (o.isOn()) setTimeout(() => { try { r.start(); } catch { /* já ativo */ } }, 250); else micEl.hidden = true; };
    }
    o.setOn(true);
    micEl.hidden = false; micTxt.textContent = '';
    try { rec.start(); } catch { /* já ativo */ }
  }
  function stop() {
    o.setOn(false); micEl.hidden = true;
    try { rec?.stop(); } catch { /* ok */ }
  }
  return { start, stop, toggle: () => (o.isOn() ? stop() : start()) };
}
