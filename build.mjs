// Gera dist/<página>/index.html com CSS e JS embutidos, mais a fonte e o favicon.
// Cada pasta de dist/ fica autossuficiente: pode ser publicada junto com as outras ou sozinha.
import { build, transform } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const PAGES = ['treino', 'sessao', 'aprender'];
const FONT = 'node_modules/@fontsource-variable/roboto-mono/files/roboto-mono-latin-wght-normal.woff2';

rmSync('dist', { recursive: true, force: true });

for (const page of PAGES) {
  const srcDir = join('src', page);
  const outDir = join('dist', page);
  const read = rel => readFileSync(join(srcDir, rel), 'utf8');
  let html = read('index.html');

  // <link rel="stylesheet" href="../shared/x.css"> → <style> minificado
  for (const [tag, href] of [...html.matchAll(/<link rel="stylesheet" href="([^"]+\.css)">/g)]) {
    const { code } = await transform(read(href), { loader: 'css', minify: true });
    html = html.replace(tag, () => `<style>${code.trim()}</style>`);
  }

  // <!-- @include ../shared/arquivo --> → conteúdo do arquivo
  html = html.replace(/<!-- @include (\S+) -->/g, (_, file) => read(file).trim());

  // <script type="module" src="./main.ts"> → bundle embutido
  const m = html.match(/<script type="module" src="([^"]+\.ts)"><\/script>/);
  if (!m) throw new Error(`${page}: script de entrada não encontrado`);
  const res = await build({
    entryPoints: [join(srcDir, m[1])], bundle: true, minify: true, format: 'iife',
    target: 'es2020', write: false, legalComments: 'none',
  });
  const js = res.outputFiles[0].text.trim();
  if (js.includes('</script')) throw new Error(`${page}: o JS contém "</script" e quebraria o HTML`);
  html = html.replace(m[0], () => `<script>${js}</script>`);

  mkdirSync(join(outDir, 'fonts'), { recursive: true });
  writeFileSync(join(outDir, 'index.html'), html);
  copyFileSync(FONT, join(outDir, 'fonts', 'roboto-mono.woff2'));
  copyFileSync(join('src', 'shared', 'logo.svg'), join(outDir, 'favicon.svg'));
  console.log(`${join(outDir, 'index.html')} pronto (${(html.length / 1024).toFixed(1)} KB)`);
}
