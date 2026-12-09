import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';

const web = new URL('../web/', import.meta.url);
const dist = new URL('../dist/', import.meta.url);
const pdf = new URL('../node_modules/pdfjs-dist/', import.meta.url);
const pdfDist = new URL('pdfjs/', dist);

const names = (await readdir(web, { withFileTypes: true }))
  .filter((file) => file.isFile() && ['.html', '.css', '.js'].includes(extname(file.name)))
  .map((file) => file.name).sort();
const files = await Promise.all(names.map(async (name) => [name, await readFile(new URL(name, web), 'utf8')]));
const version = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 12);

await mkdir(dist, { recursive: true });
for (const [name, contents] of files) {
  // Give each release new URLs so the HTML and browser modules update together.
  const references = extname(name) === '.html' ? /((?:src|href)="\.\/[\w-]+\.(?:js|css))"/g
    : /(\b(?:from\s+|import\(\s*)'\.\/[\w-]+\.js)'/g;
  const published = extname(name) === '.css' ? contents : contents.replace(references, (_, url) => `${url}?v=${version}${extname(name) === '.html' ? '"' : "'"}`);
  await writeFile(new URL(name, dist), published);
}

await mkdir(new URL('build/', pdfDist), { recursive: true });
for (const asset of ['LICENSE', 'build/pdf.mjs', 'build/pdf.worker.mjs', 'cmaps', 'iccs', 'standard_fonts', 'wasm']) {
  await cp(new URL(asset, pdf), new URL(asset, pdfDist), { recursive: true });
}

console.log('GitHub Pages files are ready in dist/.');
