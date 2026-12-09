import { classifyPages } from './scripts.js';

function readLines(content) {
  const lines = [];
  let line = '';
  let last;
  const flush = () => {
    if (line.trim()) lines.push(line.trim());
    line = '';
    last = undefined;
  };
  for (const item of content.items) {
    if (!('str' in item)) continue;
    const [, , , , x, y] = item.transform;
    const height = Math.max(1, item.height, last?.height ?? 0);
    if (last && Math.abs(y - last.y) > height * 0.48) flush();
    if (last && !/\s$/u.test(line) && !/^\s/u.test(item.str) && x - last.end > height * 0.16) line += ' ';
    line += item.str;
    last = { y, end: x + item.width, height: item.height };
    if (item.hasEOL) flush();
  }
  flush();
  return lines.join('\n');
}

export async function importPdf(file) {
  const assets = new URL('./pdfjs/', import.meta.url);
  const pdfjs = await import(new URL('build/pdf.mjs', assets).href);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('build/pdf.worker.mjs', assets).href;
  const loading = pdfjs.getDocument({
    data: await file.arrayBuffer(),
    cMapUrl: new URL('cmaps/', assets).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', assets).href,
    wasmUrl: new URL('wasm/', assets).href,
    isEvalSupported: false,
  });
  try {
    const pdf = await loading.promise;
    const pages = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      pages.push(readLines(await page.getTextContent()));
      page.cleanup();
    }
    const items = classifyPages(pages);
    if (!items.length) throw new Error('읽을 수 있는 텍스트가 없어요. 스캔한 PDF는 문자 인식(OCR)을 적용해 주세요.');
    return { items, blankPages: pages.filter((page) => !page.trim()).length };
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('암호가 설정된 PDF예요. 암호가 없는 사본을 사용해 주세요.');
    if (error.name === 'InvalidPDFException') throw new Error('PDF를 읽을 수 없어요. 파일 상태를 확인해 주세요.');
    throw error;
  } finally {
    await loading.destroy();
  }
}
