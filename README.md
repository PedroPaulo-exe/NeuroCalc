# NeuroCalc

Treino diário de cálculo mental com ábaco, feito em TypeScript, com leitura das contas em voz alta e respostas por voz.
Funciona melhor no **Chrome** ou no **Edge** (reconhecimento de voz).

**Acesse:** https://neurocalc-green.vercel.app/treino/ · [sessão](https://neurocalc-green.vercel.app/sessao/)

<!-- Imagem do site: salve o print em docs/screenshot.png e descomente a linha abaixo -->
<!-- ![NeuroCalc](docs/screenshot.png) -->

## Páginas
| página | o que é |
|--------|---------|
| [`/treino/`](https://neurocalc-green.vercel.app/treino/) | treino livre: contas sem parar, por tempo ou por quantidade, com meta diária |
| [`/sessao/`](https://neurocalc-green.vercel.app/sessao/) | sessão: 10 questões, 40 s cada, nota final e histórico |
| [`/aprender/`](https://neurocalc-green.vercel.app/aprender/) | aprender soma: passo a passo no ábaco clicável (direto, amigos do 5, amigos do 10) |

⚠️ Compatibilidade: o reconhecimento de voz funciona melhor no Google Chrome e no Microsoft Edge. O projeto pode apresentar limitações ou não funcionar corretamente no Brave e no Mozilla Firefox, especialmente nos recursos de microfone e reconhecimento de voz.

A raiz `/` redireciona para `/treino/` (configurado em `vercel.json`).

## Estrutura
```
src/
  shared/        código e estilo usados por todas as páginas
    base.css       tema, fonte, cabeçalho, palco, ábaco, rodapé
    logo.svg       logo (também vira o favicon)
    abacus.ts      ábaco em SVG
    speech.ts      leitura em voz alta e sinais sonoros
    listen.ts      microfone e leitura de números falados
    math.ts        tipos e formatação das contas
    store.ts       localStorage
    toast.ts, dom.ts
  treino/        index.html + main.ts
  sessao/        index.html + main.ts
  aprender/      index.html + main.ts
build.mjs        junta tudo em dist/<página>/
```
No build, cada página vira um único `index.html` (CSS e JS embutidos), mais a fonte e o favicon.
Cada pasta de `dist/` é autossuficiente: dá para publicar todas juntas ou só uma delas.

## Desenvolver
```
npm install
npm run build    # checa os tipos e gera dist/treino/, dist/sessao/ e dist/aprender/
npm run serve    # abre em http://localhost:3000/treino/
```

## Publicar no Vercel
Publicado em https://neurocalc-green.vercel.app. Cada push no `main` faz um novo deploy.
O `vercel.json` já define o build (`npm run build`) e a pasta de saída (`dist`).
A fonte Roboto Mono é servida pelo próprio site (pacote `@fontsource-variable/roboto-mono`), sem Google Fonts.

## Treino livre
- `tab` reiniciar · `enter`/`espaço` confirmar · `esc` pular · `ctrl+m` liga/desliga o microfone
- A resposta certa avança sozinha. Clique em "hoje …" no topo para mudar a meta diária (25/50/100/200).
- Voz: a resposta ("cinquenta e sete" ou "57"), "repetir" (reinicia o teste, também na tela de resultado), "próximo", "ler a conta", "parar",
  "soma", "subtração", "multiplicação", "divisão", "aleatório", "dois algarismos", "tempo", "contas".
- Soma/subtração: 2, 3 ou 5 parcelas com N algarismos; a subtração nunca dá negativo.
  Multiplicação: N algarismos × 1 algarismo (× 2 algarismos no nível 3). Divisão: sempre exata.

## Sessão
- Play: 10 questões, 40 segundos por questão; se o tempo acabar, conta como erro e mostra a resposta.
- Soma e subtração com 2 ou 3 algarismos; multiplicação e divisão com 2 algarismos
  (2 × 1 alg. por padrão, ou 2 × 2 alg.). A divisão é sempre exata e o resultado tem 2 algarismos.
- Pausar (`esc`), pular e parar. No fim: média de acertos, nota, tempo médio e a lista das 10 contas. `h` abre o histórico.
- Voz: "repetir" (joga de novo, também na tela de resultado), "começar", "pausar", "continuar", "pular", "ler a conta", "parar", "desligar microfone" e a resposta falada.

## Aprender soma
- Uma conta por vez, coluna por coluna, **da esquerda para a direita** (padrão do ábaco; dá para inverter nas opções).
- Cada passo mostra a regra (direto, amigos do 5, amigos do 10) e quais contas mover. Clique nas contas do ábaco para fazer.
- `espaço` mostra o passo animado · `z` refaz o passo · `n` nova conta.

Progresso, recordes, histórico e opções ficam salvos no navegador (localStorage).
