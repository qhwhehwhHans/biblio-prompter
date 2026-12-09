import { clamp, scriptRows } from './scripts.js';

export function offsetAt(clock, limit, now = Date.now()) {
  const elapsed = clock.running ? Math.max(0, now - clock.time) / 1000 : 0;
  return clamp(clock.offset + elapsed * clock.speed, 0, limit);
}

export function cursorAt(offsets, offset) {
  const last = offsets.length - 1;
  if (last < 1 || offset <= 0) return 0;
  if (offset >= offsets[last]) return last;
  let low = 0;
  let high = last;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (offsets[middle] <= offset) low = middle;
    else high = middle;
  }
  return low + (offset - offsets[low]) / Math.max(1, offsets[high] - offsets[low]);
}

export function offsetFor(offsets, cursor) {
  const last = offsets.length - 1;
  if (last < 1 || cursor <= 0) return 0;
  const index = Math.floor(cursor);
  if (index >= last) return offsets[last];
  return offsets[index] + (cursor - index) * (offsets[index + 1] - offsets[index]);
}

export class PromptView {
  constructor(element, { mirrored = false, empty = '' } = {}) {
    this.element = element;
    this.mirrored = mirrored;
    this.layer = document.createElement('div');
    this.layer.className = 'prompt-layer';
    this.guide = document.createElement('div');
    this.guide.className = 'prompt-line';
    this.guide.setAttribute('aria-hidden', 'true');
    this.content = document.createElement('div');
    this.content.className = 'prompt-content';
    this.empty = document.createElement('div');
    this.empty.className = 'prompt-empty';
    this.empty.textContent = empty;
    this.layer.append(this.guide, this.content);
    this.element.replaceChildren(this.layer, this.empty);
    this.offsets = [0];
    this.cues = [];
    this.dialogue = [];
    this.passedCount = 0;
  }

  setScript(script) {
    const rows = scriptRows(script);
    const elements = document.createDocumentFragment();
    for (const { type, text, speaker, color } of rows) {
      const block = document.createElement('div');
      block.className = 'prompt-block';
      const body = document.createElement('p');
      body.textContent = text || '\u00a0';
      if (type === '장면 제목') block.classList.add('scene');
      if (type === '그외') block.classList.add('direction');
      if (type === '인물 대사' && speaker) {
        const name = document.createElement('span');
        name.className = 'speaker-name';
        name.textContent = speaker;
        const ink = color ?? '#a5e6c7';
        block.style.setProperty('--speaker-color', ink);
        body.style.color = `color-mix(in srgb, #f5f6f2, ${ink} ${script.tint}%)`;
        block.append(name);
      } else if (type === '그외' && speaker && !/^[（(]/u.test(text)) {
        body.textContent = `${speaker}: ${text}`;
      }
      block.append(body);
      elements.append(block);
    }
    this.content.replaceChildren(elements);
    this.rows = rows;
    this.dialogue = [];
    this.passedCount = 0;
    this.empty.hidden = Boolean(script) || !this.empty.textContent;
    this.layer.hidden = !script;
  }

  measure(settings) {
    const scale = clamp(this.element.clientWidth / 720, 0.16, 2.0);
    this.element.style.setProperty('--prompt-font', `${settings.fontSize * scale}px`);
    this.element.style.setProperty('--margin', `${settings.margin}%`);
    this.element.style.setProperty('--text-align', settings.align);
    this.element.style.setProperty('--mirror-x', this.mirrored && settings.flipX ? '-1' : '1');
    this.element.style.setProperty('--mirror-y', this.mirrored && settings.flipY ? '-1' : '1');
    this.guide.hidden = !settings.guide;
    this.readingLine = this.element.clientHeight * 0.34;
    if (!this.rows.length || !this.element.clientWidth) {
      this.offsets = [0];
      this.cues = [];
      return;
    }
    const blocks = [...this.content.children];
    const offsets = blocks.map((block) => block.offsetTop);
    this.cues = [];
    this.dialogue = [];
    for (const [index, { type, text }] of this.rows.entries()) {
      if (type !== '인물 대사' && !(type === 'text' && text.trim())) continue;
      const block = blocks[index];
      this.cues.push(index === 0 ? 0 : offsets[index]);
      this.dialogue.push({ block, end: offsets[index] + block.offsetHeight });
    }
    offsets[0] = 0;
    const lineHeight = parseFloat(getComputedStyle(this.content).lineHeight);
    const end = Math.max(offsets.at(-1) + 1, this.content.offsetHeight - lineHeight);
    this.offsets = [...offsets, end];
  }

  paint(offset) {
    this.content.style.setProperty('--offset', `${this.readingLine - offset}px`);
    while (this.passedCount < this.dialogue.length && this.dialogue[this.passedCount].end <= offset) {
      this.dialogue[this.passedCount].block.classList.add('passed');
      this.passedCount += 1;
    }
    while (this.passedCount > 0 && this.dialogue[this.passedCount - 1].end > offset) {
      this.passedCount -= 1;
      this.dialogue[this.passedCount].block.classList.remove('passed');
    }
  }
}
