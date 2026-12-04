// Níveis (notas) usados no treino e na sessão.
// x = quantas vezes o tempo de um mestre (nível dan) · acc = % mínima de acertos
export const GRADES = [
  { g: 'SS', x: 1, acc: 100, what: 'nível de mestre' },
  { g: 'S', x: 2, acc: 90, what: 'avançado (dan)' },
  { g: 'A', x: 3.5, acc: 80, what: 'muito bom' },
  { g: 'B', x: 6, acc: 70, what: 'bom' },
  { g: 'C', x: 10, acc: 50, what: 'em progresso' },
] as const;

export const NONE = { g: 'D', what: 'continue treinando' } as const;

/** do pior para o melhor, derivado de GRADES para não ficar dessincronizado */
export const ORDER: string[] = [NONE.g, ...GRADES.map(x => x.g).reverse()];
export const rank = (g: string) => ORDER.indexOf(g);
