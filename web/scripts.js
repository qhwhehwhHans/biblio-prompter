export const palette = [
  ['민트', '#99DFCA'], ['살구', '#FFC797'], ['하늘', '#A5CEFF'], ['장미', '#F6ABBF'],
  ['연보라', '#C6B5F5'], ['레몬', '#EBDD94'], ['연두', '#BBDF9F'], ['라일락', '#E0B0E6'],
  ['청록', '#91D6DC'], ['산호', '#FFAF9D'], ['수국', '#ADBCF5'], ['모래', '#DFC9A9'],
];

export const rowTypes = ['장면 제목', '인물 대사', '그외'];
export const defaults = { speed: 55, fontSize: 48, margin: 10, align: 'left', guide: true, flipX: false, flipY: false };
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const asText = (value) => typeof value === 'string' ? value : '';

export function speakerKey(speaker) {
  return speaker.replace(/\s*\((목소리|음성)\)\s*$/u, '').trim().normalize();
}

export function speakerColors(items) {
  const colors = new Map();
  for (const item of items) {
    const name = speakerKey(item.speaker);
    if (item.type !== '인물 대사' || !name) continue;
    if (item.color || !colors.has(name)) colors.set(name, item.color);
  }
  return colors;
}

function applyColors(items) {
  const colors = new Map([...speakerColors(items)].filter(([, color]) => /^#[0-9a-f]{6}$/i.test(color ?? '')));
  const used = new Set([...colors.values()].map((color) => color.toUpperCase()));
  return items.map((item) => {
    const name = speakerKey(item.speaker);
    if (item.type !== '인물 대사' || !name) return item;
    if (!colors.has(name)) {
      let hash = 0;
      for (const character of name) hash = (31 * hash + character.codePointAt(0)) % 65521;
      const ordered = palette.map((_, index) => palette[(hash + index) % palette.length][1]);
      const color = ordered.find((candidate) => !used.has(candidate)) ?? ordered[0];
      colors.set(name, color);
      used.add(color);
    }
    return { ...item, color: colors.get(name) };
  });
}

export function normalizeScript(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const title = asText(entry.title ?? entry.Title).trim();
  const rawItems = entry.items ?? entry.Items;
  const rows = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];
  const items = applyColors(rows.filter((row) => row && asText(row.text).trim()).map((row) => ({
    type: rowTypes.includes(row.type) ? row.type : '그외',
    speaker: asText(row.speaker).trim(),
    text: row.text.trim(),
    color: /^#[0-9a-f]{6}$/i.test(row.color ?? '') ? row.color : undefined,
  })));
  const body = items.length ? items.map((item) => item.speaker ? `${item.speaker}: ${item.text}` : item.text).join('\n') : asText(entry.body ?? entry.Body);
  if (!title || !body.trim()) return null;
  const tint = entry.tint ?? entry.Tint;
  return { id: asText(entry.id) || crypto.randomUUID(), title, body, items, tint: Number.isFinite(tint) ? clamp(tint, 10, 20) : 15 };
}

export function normalizeSettings(raw) {
  const saved = { ...defaults, ...raw };
  return {
    speed: Number.isFinite(saved.speed) ? clamp(saved.speed, 10, 500) : defaults.speed,
    fontSize: Number.isFinite(saved.fontSize) ? clamp(saved.fontSize, 20, 110) : defaults.fontSize,
    margin: Number.isFinite(saved.margin) ? clamp(saved.margin, 3, 26) : defaults.margin,
    align: ['left', 'center', 'right'].includes(saved.align) ? saved.align : defaults.align,
    guide: saved.guide !== false,
    flipX: saved.flipX === true,
    flipY: saved.flipY === true,
  };
}

export function initialScript() {
  return normalizeScript({
    id: 'rehearsal', title: '첫 리허설',
    items: [
      { type: '장면 제목', text: '장면 1  ·  무대 뒤' },
      { type: '인물 대사', speaker: '지우', color: '#99DFCA', text: '준비됐어? 조명이 켜지면 우리가 먼저 들어가는 거야.' },
      { type: '인물 대사', speaker: '서윤', color: '#FFC797', text: '응. 첫 대사는 내가 할게. 네가 한 걸음 뒤에서 따라와.' },
      { type: '그외', text: '(조명이 천천히 밝아진다.)' },
      { type: '장면 제목', text: '장면 2  ·  무대 위' },
      { type: '인물 대사', speaker: '서윤', color: '#FFC797', text: '여러분, 오래 기다리셨죠? 지금부터 이야기를 시작할게요.' },
      { type: '인물 대사', speaker: '지우', color: '#99DFCA', text: '오늘 이 자리에 함께해 주셔서 고맙습니다.' },
    ],
  });
}

export function scriptRows(script) {
  if (!script) return [];
  if (script.items.length) return script.items;
  return script.body.replace(/\r\n?/g, '\n').split('\n').map((text) => ({ type: 'text', text }));
}

export function scriptDescription(script) {
  if (script.items.length) {
    const scenes = script.items.filter(({ type }) => type === '장면 제목').length;
    const cues = script.items.filter(({ type }) => type === '인물 대사').length;
    return `${scenes}개 장면 · ${cues}개 대사`;
  }
  return `텍스트 · ${scriptRows(script).filter(({ text }) => text.trim()).length}줄`;
}

const scenePattern = /^(?:프롤로그|에필로그|(?:제\s*)?\d+\s*[장막]|장면\s*\d+)(?:$|[.．:：\s-])/u;
const speakerPattern = /^([\p{L}][\p{L}\p{N} ·_-]{0,24}(?:\s*\([^():]{1,16}\))?)\s*[:：]\s*(.*)$/u;
const outsideScene = /^(드라마 후 나눔 질문|나눔 질문|등장인물|무대 구성)(?:$|\s*[:：])/u;

export function classifyPages(pages) {
  const pageLines = pages.map((page) => page.trim().split(/\r?\n/u));
  const headers = new Map();
  for (const [first] of pageLines) {
    const title = first.trim();
    if (title) headers.set(title, (headers.get(title) ?? 0) + 1);
  }
  const lines = [];
  for (const page of pageLines) {
    for (const [index, row] of page.entries()) {
      const line = row.trim();
      if (!line || /^-\s*\d+\s*-$/.test(line)) continue;
      if (!index && headers.get(line) > 1 && !scenePattern.test(line) && !/[:：(（]/.test(line) && lines.includes(line)) continue;
      lines.push(line);
    }
  }
  let inScene = !lines.some((line) => scenePattern.test(line));
  const items = [];
  for (const line of lines) {
    const speaker = inScene ? line.match(speakerPattern) : null;
    if (scenePattern.test(line)) {
      inScene = true;
      items.push({ type: '장면 제목', speaker: '', text: line });
    } else if (outsideScene.test(line)) {
      inScene = false;
      items.push({ type: '그외', speaker: '', text: line });
    } else if (speaker) {
      for (const part of speaker[2].split(/([（(][^()（）]*[）)])/u)) {
        if (part.trim()) items.push({ type: /^[（(]/u.test(part.trim()) ? '그외' : '인물 대사', speaker: speaker[1].trim(), text: part.trim() });
      }
    } else {
      const last = items.at(-1);
      if (inScene && last?.type === '인물 대사' && !/^[（(“"]/u.test(line)) last.text += ` ${line}`;
      else items.push({ type: '그외', speaker: '', text: line });
    }
  }
  return items;
}
