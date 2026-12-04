import { $ } from './dom';

let toastT = 0;
/** mostra uma mensagem rápida; ms = quanto tempo fica na tela */
export function toast(msg: string, ms = 3800) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = window.setTimeout(() => el.classList.remove('show'), ms);
}
