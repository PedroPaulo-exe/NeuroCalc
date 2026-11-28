// Ábaco desenhado em SVG: mostra o número digitado nas contas.
// Opcional: contas clicáveis (onBead), nomes das casas embaixo (labels) e destaque de colunas (.col).
export interface AbacusOptions {
  /** chamado ao clicar numa conta: rod = índice da haste (0 = esquerda), bead = 'h' (de cima) ou 0–3 (de baixo, 0 = junto da barra) */
  onBead?: (rod: number, bead: 'h' | number) => void;
  /** nomes das casas da direita para a esquerda (ex.: ['U', 'D', 'C']) */
  labels?: string[];
}

export function createAbacus(el: HTMLElement, rods = 7, opts: AbacusOptions = {}): (v: string) => void {
  const W = rods * 40 + 16;
  const H = opts.labels ? 178 : 156;
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  s += `<rect x="2" y="4" width="${W - 4}" height="148" rx="7" fill="#2c2e31" stroke="#646669" stroke-width="3"/>`;
  for (let i = 0; i < rods; i++) s += `<rect class="col" data-c="${i}" x="${9 + i * 40}" y="7" width="38" height="142" rx="4"/>`;
  for (let i = 0; i < rods; i++) s += `<line x1="${28 + i * 40}" y1="6" x2="${28 + i * 40}" y2="150" stroke="#646669" stroke-width="2.5"/>`;
  s += `<rect x="2" y="50" width="${W - 4}" height="6" fill="#646669"/>`;
  for (let i = 0; i < rods; i++) {
    const x = 28 + i * 40;
    if ((rods - 1 - i) % 3 === 0) s += `<circle cx="${x}" cy="53" r="2" fill="#323437"/>`;
    s += `<ellipse class="bd" data-h="${i}" cx="${x}" cy="22" rx="16" ry="9"/>`;
    for (let j = 0; j < 4; j++) s += `<ellipse class="bd" data-e="${i}-${j}" cx="${x}" cy="${85 + j * 18}" rx="16" ry="8.5"/>`;
    const lbl = opts.labels?.[rods - 1 - i];
    if (lbl) s += `<text class="lbl" x="${x}" y="171" text-anchor="middle">${lbl}</text>`;
  }
  el.innerHTML = s + '</svg>';

  const heaven: SVGElement[] = [];
  const earth: SVGElement[][] = [];
  for (let i = 0; i < rods; i++) {
    heaven.push(el.querySelector(`[data-h="${i}"]`) as SVGElement);
    earth.push([0, 1, 2, 3].map(j => el.querySelector(`[data-e="${i}-${j}"]`) as SVGElement));
  }

  const onBead = opts.onBead;
  if (onBead) {
    el.addEventListener('click', e => {
      const b = (e.target as Element).closest('[data-h],[data-e]') as SVGElement | null;
      if (!b) return;
      if (b.dataset.h !== undefined) onBead(Number(b.dataset.h), 'h');
      else { const [r, j] = b.dataset.e!.split('-').map(Number); onBead(r, j); }
    });
  }

  return (v: string) => {
    const ds = v.slice(-rods).padStart(rods, '0');
    for (let i = 0; i < rods; i++) {
      const d = Number(ds[i]);
      heaven[i].classList.toggle('on', d >= 5);
      heaven[i].style.transform = d >= 5 ? 'translateY(18px)' : '';
      earth[i].forEach((b, j) => {
        const on = j < d % 5;
        b.classList.toggle('on', on);
        b.style.transform = on ? 'translateY(-20px)' : '';
      });
    }
  };
}
