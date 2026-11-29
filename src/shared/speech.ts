// Leitura em voz alta (pt-BR) e sinais sonoros.
import { toast } from './toast';

export function createSpeaker(opts: { keepAlive?: boolean } = {}) {
  const synth: SpeechSynthesis | null = 'speechSynthesis' in window ? window.speechSynthesis : null;
  let ptVoice: SpeechSynthesisVoice | undefined;
  const pickVoice = () => {
    if (!synth) return;
    const vs = synth.getVoices();
    ptVoice = vs.find(v => v.lang.toLowerCase().startsWith('pt-br')) || vs.find(v => v.lang.toLowerCase().startsWith('pt'));
  };
  if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }

  const keep: SpeechSynthesisUtterance[] = []; // evita que o GC corte a fala no Chrome
  let speaking = false, speakT = 0, checkT = 0, warned = false;
  const warn = (msg: string) => { if (!warned) { warned = true; toast(msg); } };

  // Mantém a saída de áudio acordada: sem isso o sistema (PipeWire/Pulse, Bluetooth)
  // suspende o alto-falante no silêncio e o começo de cada leitura sai baixo ou cortado.
  let actx: AudioContext | null = null;
  function keepAwake() {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    if (!actx) {
      try {
        actx = new AC();
        const osc = actx.createOscillator(), g = actx.createGain();
        osc.frequency.value = 30; g.gain.value = 0.0005; // inaudível, mas mantém o fluxo ativo
        osc.connect(g).connect(actx.destination); osc.start();
      } catch { actx = null; return; }
    }
    if (actx.state === 'suspended') actx.resume().catch(() => {});
  }

  function tones(notes: [freq: number, at: number][], type: OscillatorType, vol: number, len: number) {
    keepAwake();
    const ctx = actx;
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.01;
    for (const [f, dt] of notes) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + dt);
      g.gain.exponentialRampToValueAtTime(vol, t0 + dt + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + len);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + dt); o.stop(t0 + dt + len + 0.02);
    }
  }
  /** sinal curto de erro: dois toques graves descendentes */
  const errorBeep = () => tones([[220, 0], [165, 0.13]], 'triangle', 0.8, 0.14);
  /** sinal curto de acerto: dois toques agudos ascendentes */
  const okBeep = () => tones([[660, 0], [990, 0.08]], 'triangle', 0.6, 0.12);
  /** sinal de recomeço: três notas subindo (dó, mi, sol) */
  const restartBeep = () => tones([[523, 0], [659, 0.08], [784, 0.16]], 'triangle', 0.55, 0.14);

  function say(text: string) {
    if (opts.keepAlive) keepAwake();
    if (!synth) { warn('Este navegador não tem leitura em voz. Use o Chrome, o Edge ou o Safari.'); return; }
    clearTimeout(speakT); clearTimeout(checkT);
    if (synth.speaking || synth.pending) synth.cancel();
    speakT = window.setTimeout(() => {
      if (!ptVoice) pickVoice();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'pt-BR'; u.rate = 1.1; u.volume = 1;
      if (ptVoice) u.voice = ptVoice;
      let started = false;
      const done = () => { const i = keep.indexOf(u); if (i >= 0) keep.splice(i, 1); setTimeout(() => { speaking = false; }, 150); };
      u.onstart = () => { started = true; speaking = true; };
      u.onend = done;
      u.onerror = (e: SpeechSynthesisErrorEvent) => {
        done();
        if (e.error === 'not-allowed') warn('O navegador bloqueou a leitura em voz. Clique na página e tente de novo.');
        else if (e.error === 'language-unavailable' || e.error === 'voice-unavailable') warn('Não há voz em português instalada neste aparelho.');
      };
      keep.push(u); if (keep.length > 6) keep.shift();
      synth.resume();
      synth.speak(u);
      checkT = window.setTimeout(() => {
        if (!started && !synth.speaking) warn('A leitura não tocou. Confira o volume e se o navegador permite som nesta página.');
      }, 3000);
      window.setTimeout(() => { if (speaking && !synth.speaking) speaking = false; }, 10000);
    }, 60);
  }

  return {
    say,
    hush() { clearTimeout(speakT); synth?.cancel(); },
    /** true enquanto a voz está falando (para o microfone não ouvir a própria leitura) */
    isSpeaking: () => speaking,
    resetWarn() { warned = false; },
    keepAwake,
    errorBeep,
    okBeep,
    restartBeep,
  };
}
