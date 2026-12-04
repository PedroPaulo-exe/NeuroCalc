export type Op = 'add' | 'sub' | 'mul' | 'div';
export interface Problem { op: Op; terms: number[]; answer: number }

export const OPS: Op[] = ['add', 'sub', 'mul', 'div'];
export const SYM: Record<Op, string> = { add: '+', sub: '−', mul: '×', div: '÷' };
const SAY: Record<Op, string> = { add: 'mais', sub: 'menos', mul: 'vezes', div: 'dividido por' };

/** inteiro aleatório entre a e b (inclusive) */
export const ri = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
export const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
/** número aleatório com exatamente n dígitos */
export const randNum = (n: number) => ri(n === 1 ? 1 : 10 ** (n - 1), 10 ** n - 1);
/** embaralha o array no lugar (Fisher–Yates) e o devolve */
export function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = ri(0, i); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const fmt = (p: Problem) => p.terms.join(` ${SYM[p.op]} `);
export const fmtHTML = (p: Problem) => p.terms.join(` <span class="op">${SYM[p.op]}</span> `);
export const sayP = (p: Problem) => p.terms.join(` ${SAY[p.op]} `);

const pad = (n: number) => String(n).padStart(2, '0');
/** chave AAAA-MM-DD no fuso local */
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
