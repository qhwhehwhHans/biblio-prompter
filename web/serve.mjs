import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const pdfRoot = resolve(root, '../node_modules/pdfjs-dist');
const port = Number(process.argv[2] ?? 4173);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('사용법: node web/serve.mjs [포트]');
  process.exit(1);
}

const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm', '.json': 'application/json; charset=utf-8',
};

const server = createServer(async (request, response) => {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let route;
  try { route = decodeURIComponent(new URL(request.url, `http://127.0.0.1:${port}`).pathname); }
  catch { response.writeHead(400).end(); return; }

  const pdfAsset = route.startsWith('/pdfjs/');
  const directory = pdfAsset ? pdfRoot : root;
  const asset = pdfAsset ? route.slice('/pdfjs/'.length) : route === '/' ? 'index.html' : route.slice(1);
  const filename = resolve(directory, asset);
  const remainder = relative(directory, filename);
  const isWebFile = !asset.includes('/') && ['.html', '.js', '.css'].includes(extname(asset));
  const isPdfFile = /^(build\/pdf(?:\.worker)?\.mjs|(?:cmaps|standard_fonts|wasm|iccs)\/[\w.-]+)$/u.test(asset);
  if (!remainder || remainder === '..' || remainder.startsWith(`..${sep}`) || resolve(directory, remainder) !== filename || !(pdfAsset ? isPdfFile : isWebFile)) {
    response.writeHead(404).end();
    return;
  }

  try {
    const info = await stat(filename);
    if (!info.isFile()) { response.writeHead(404).end(); return; }
    response.writeHead(200, {
      'Content-Type': mime[extname(filename)] ?? 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(filename).on('error', () => response.destroy()).pipe(response);
  } catch { response.writeHead(404).end(); }
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `포트 ${port}를 사용 중이에요. node web/serve.mjs ${port + 1}로 실행해 주세요.` : error.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => console.log(`비블리오 프롬프터: http://127.0.0.1:${port}/`));
