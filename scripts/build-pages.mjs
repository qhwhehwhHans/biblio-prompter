import { cp, mkdir, readdir } from 'node:fs/promises';
import { extname } from 'node:path';

const web = new URL('../web/', import.meta.url);
const dist = new URL('../dist/', import.meta.url);
const pdf = new URL('../node_modules/pdfjs-dist/', import.meta.url);
const pdfDist = new URL('pdfjs/', dist);

await mkdir(dist, { recursive: true });
for (const file of await readdir(web, { withFileTypes: true })) {
  if (file.isFile() && ['.html', '.css', '.js'].includes(extname(file.name))) {
    await cp(new URL(file.name, web), new URL(file.name, dist));
  }
}

await mkdir(new URL('build/', pdfDist), { recursive: true });
for (const asset of ['LICENSE', 'build/pdf.mjs', 'build/pdf.worker.mjs', 'cmaps', 'iccs', 'standard_fonts', 'wasm']) {
  await cp(new URL(asset, pdf), new URL(asset, pdfDist), { recursive: true });
}

console.log('GitHub Pages files are ready in dist/.');
