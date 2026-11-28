// Ábaco desenhado em SVG: mostra o número digitado nas contas.
export function createAbacus(el: HTMLElement, rods = 7): (v: string) => void {
  const W = rods * 40 + 16;
  let s = `<svg viewBox="0 0 ${W} 156" xmlns="http://www.w3.org/2000/svg">`;
  s += `<rect x="2" y="4" width="${W - 4}" height="148" rx="7" fill="#2c2e31" stroke="#646669" stroke-width="3"/>`;
  for (let i = 0; i < rods; i++) s += `<line x1="${28 + i * 40}" y1="6" x2="${28 + i * 40}" y2="150" stroke="#646669" stroke-width="2.5"/>`;
  s += `<rect x="2" y="50" width="${W - 4}" height="6" fill="#646669"/>`;
  for (let i = 0; i < rods; i++) {
    const x = 28 + i * 40;
    if ((rods - 1 - i) % 3 === 0) s += `<circle cx="${x}" cy="53" r="2" fill="#323437"/>`;
    s += `<ellipse class="bd" data-h="${i}" cx="${x}" cy="22" rx="16" ry="9"/>`;
    for (let j = 0; j < 4; j++) s += `<ellipse class="bd" data-e="${i}-${j}" cx="${x}" cy="${85 + j * 18}" rx="16" ry="8.5"/>`;
  }
  el.innerHTML = s + '</svg>';

  const heaven: SVGElement[] = [];
  const earth: SVGElement[][] = [];
  for (let i = 0; i < rods; i++) {
    heaven.push(el.querySelector(`[data-h="${i}"]`) as SVGElement);
    earth.push([0, 1, 2, 3].map(j => el.querySelector(`[data-e="${i}-${j}"]`) as SVGElement));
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
