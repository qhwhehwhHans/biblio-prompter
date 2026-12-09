import { makeEditor } from './editor.js';
import { PromptView, cursorAt, offsetAt, offsetFor } from './prompt.js';
import { clamp, initialScript, normalizeScript, normalizeSettings, palette, scriptDescription, speakerColors, speakerKey } from './scripts.js';

const $ = (id) => document.getElementById(id);
const storage = { scripts: 'biblio.scripts.v1', settings: 'biblio.settings.v1', lastScript: 'biblio.lastScript.v1' };
const view = new PromptView($('operator-view'), { empty: '새 대본을 쓰거나 PDF 대본을 가져오세요.' });
const preview = new PromptView($('stage-preview'), { mirrored: true });
const progress = $('progress');
const play = $('play');
const notice = $('notice');

function read(key, fallback) {
  try {
    const text = localStorage.getItem(key);
    return text === null ? fallback : JSON.parse(text);
  } catch { return fallback; }
}

function save(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
    return true;
  } catch { return false; }
}

function scriptArray(value) {
  return Array.isArray(value) ? value.map(normalizeScript).filter(Boolean) : [];
}

let scripts = scriptArray(read(storage.scripts, [initialScript()]));
let settings = normalizeSettings(read(storage.settings, {}));
let current = scripts.find(({ id }) => id === read(storage.lastScript, null)) ?? scripts[0] ?? null;
let scriptRevision = 0;
let clock = { offset: 0, time: Date.now(), running: false, speed: settings.speed };
let previousTap;
let animation = 0;
let noticeTimer;
let stageWindow;
let stageChannel;
let stageWatch;
let importBusy = false;
let removing;

function notify(message, temporary = true) {
  clearTimeout(noticeTimer);
  notice.hidden = !message;
  notice.textContent = message;
  if (message && temporary) noticeTimer = setTimeout(() => { notice.hidden = true; }, 3600);
}

function recentScripts() {
  return scriptArray(read(storage.scripts, scripts));
}

function writeScripts(next) {
  if (!save(storage.scripts, next)) return false;
  scripts = next;
  return true;
}

function fill(range) {
  range.style.setProperty('--range-fill', `${100 * (range.valueAsNumber - Number(range.min)) / (Number(range.max) - Number(range.min))}%`);
}

function renderLibrary() {
  $('script-count').textContent = `${scripts.length}개`;
  $('backup').disabled = scripts.length === 0;
  const fragment = document.createDocumentFragment();
  for (const script of scripts) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'script-item';
    item.title = script.title;
    if (current?.id === script.id) item.setAttribute('aria-current', 'true');
    const marker = document.createElement('span');
    marker.className = 'script-marker';
    marker.setAttribute('aria-hidden', 'true');
    const labels = document.createElement('span');
    const name = document.createElement('span');
    name.className = 'script-name';
    name.textContent = script.title;
    const meta = document.createElement('span');
    meta.className = 'script-meta';
    meta.textContent = scriptDescription(script);
    labels.append(name, meta);
    item.append(marker, labels);
    item.addEventListener('click', () => {
      if (current?.id !== script.id) selectScript(script, { focusList: true });
    });
    item.addEventListener('dblclick', () => {
      if (!importBusy) editScript(current);
    });
    fragment.append(item);
  }
  if (!scripts.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-list';
    empty.textContent = '저장된 대본이 없어요.';
    fragment.append(empty);
  }
  $('script-list').replaceChildren(fragment);
}

function updateEditingControls() {
  $('new-script').disabled = importBusy;
  $('import-pdf').disabled = importBusy;
  $('restore').disabled = importBusy;
  $('edit-script').disabled = importBusy || !current;
  $('remove-script').disabled = importBusy || !current;
}

function setChannelStatus(status) {
  const state = $('stage-status');
  state.dataset.connected = String(status === '무대 연결됨');
  state.lastElementChild.textContent = status;
  $('open-stage').setAttribute('aria-pressed', String(Boolean(stageWindow)));
  $('open-stage').lastElementChild.textContent = stageWindow ? '무대 닫기' : '무대 열기';
}

function syncStage(layout = false) {
  if (!stageChannel) return;
  stageChannel.postMessage(layout
    ? { type: 'layout', script: current, scriptRevision, settings, offsets: view.offsets, clock }
    : { type: 'clock', clock });
}

function disconnectStage(closeWindow) {
  clearInterval(stageWatch);
  if (stageChannel) {
    stageChannel.postMessage({ type: 'disconnect' });
    stageChannel.close();
    stageChannel = undefined;
  }
  if (closeWindow && stageWindow && !stageWindow.closed) stageWindow.close();
  stageWindow = undefined;
  setChannelStatus('무대 대기');
}

function toggleStage() {
  if (stageWindow && !stageWindow.closed) {
    disconnectStage(true);
    return;
  }
  if (stageChannel) disconnectStage(false);
  const key = `biblio-stage-${crypto.randomUUID()}`;
  stageChannel = new BroadcastChannel(key);
  stageChannel.addEventListener('message', ({ data }) => {
    if (data?.type === 'ready') {
      setChannelStatus('무대 연결됨');
      syncStage(true);
    } else if (data?.type === 'command') {
      switch (data.command) {
        case 'play': togglePlayback(); break;
        case 'rewind': setClock(0, false); break;
        case 'previous': previousFromKeyboard(); break;
        case 'next': moveCue(1); break;
        case 'speed-up': adjustSpeed(1); break;
        case 'speed-down': adjustSpeed(-1); break;
      }
    }
  });
  const stageUrl = new URL('./stage.html', location.href);
  stageUrl.search = new URL(import.meta.url).search;
  stageUrl.hash = key;
  stageWindow = window.open(stageUrl.href, key, 'popup,width=1000,height=650');
  if (!stageWindow) {
    disconnectStage(false);
    notify('팝업이 차단됐어요. 이 페이지의 팝업을 허용하고 무대 열기를 다시 눌러 주세요.');
    return;
  }
  setChannelStatus('무대 연결 중');
  stageWatch = setInterval(() => { if (stageWindow?.closed) disconnectStage(false); }, 450);
}

function updatePlaybackButton() {
  play.dataset.playing = String(clock.running);
  play.lastElementChild.textContent = clock.running ? '일시정지' : '재생';
}

function draw() {
  const limit = view.offsets.at(-1);
  const offset = offsetAt(clock, limit);
  view.paint(offset);
  preview.paint(offsetFor(preview.offsets, cursorAt(view.offsets, offset)));
  const step = limit ? Math.round(offset * 1000 / limit) : 0;
  if (progress.valueAsNumber !== step) {
    progress.value = step;
    fill(progress);
  }
  const percentage = `${Math.round(step / 10)}%`;
  if ($('readout').textContent !== percentage) {
    $('readout').textContent = percentage;
    progress.setAttribute('aria-valuetext', percentage);
  }
  if (clock.running && offset >= limit) {
    clock = { ...clock, offset: limit, running: false };
    updatePlaybackButton();
    syncStage();
  }
  if (clock.running && !animation) {
    animation = requestAnimationFrame(() => { animation = 0; draw(); });
  }
}

function setClock(offset, running, layout = false) {
  previousTap = undefined;
  const limit = view.offsets.at(-1);
  clock = { offset: clamp(offset, 0, limit), time: Date.now(), running: Boolean(running && current && limit > 0), speed: settings.speed };
  updatePlaybackButton();
  draw();
  syncStage(layout);
}

function currentCursor() {
  return cursorAt(view.offsets, offsetAt(clock, view.offsets.at(-1)));
}

function measure(cursor) {
  view.measure(settings);
  preview.measure(settings);
  setClock(offsetFor(view.offsets, cursor), clock.running, true);
}

function applyScript(script, cursor) {
  current = script;
  scriptRevision += 1;
  view.setScript(script);
  preview.setScript(script);
  measure(cursor);
}

function selectScript(script, { focusList = false } = {}) {
  clock.running = false;
  applyScript(script, 0);
  save(storage.lastScript, script?.id ?? null);
  $('script-title').textContent = script?.title ?? '대본 없음';
  $('script-detail').textContent = script ? scriptDescription(script) : '';
  for (const id of ['play', 'previous', 'next', 'rewind', 'progress']) $(id).disabled = !script;
  updateEditingControls();
  renderLibrary();
  renderCharacters();
  if (focusList) $('script-list').querySelector('[aria-current]')?.focus({ preventScroll: true });
}

function togglePlayback() {
  if (!current) return;
  const limit = view.offsets.at(-1);
  const offset = offsetAt(clock, limit);
  setClock(!clock.running && offset >= limit ? 0 : offset, !clock.running);
}

function moveCue(direction) {
  const offset = offsetAt(clock, view.offsets.at(-1));
  const next = direction > 0 ? view.cues.find((cue) => cue > offset + 1) : view.cues.findLast((cue) => cue < offset - 1);
  if (next !== undefined) setClock(next, clock.running);
  else if (direction < 0 && offset > 0) setClock(0, clock.running);
}

function previousFromKeyboard() {
  if (!current) return;
  const now = performance.now();
  if (previousTap && now - previousTap.time <= 300) {
    setClock(previousTap.target, clock.running);
    return;
  }
  const offset = offsetAt(clock, view.offsets.at(-1));
  const activeCue = view.cues.findLastIndex((cue) => cue <= offset + 1);
  moveCue(-1);
  previousTap = { time: now, target: view.cues[activeCue - 2] ?? 0 };
}

function movePixels(delta) {
  if (current) setClock(offsetAt(clock, view.offsets.at(-1)) + delta, clock.running);
}

const speedRange = { id: 'speed', key: 'speed', unit: ' px/s' };
const ranges = [
  speedRange,
  { id: 'font-size', key: 'fontSize', unit: ' px' },
  { id: 'margin', key: 'margin', unit: '%' },
];
const switches = [['show-guide', 'guide'], ['flip-x', 'flipX'], ['flip-y', 'flipY']];

function updateSettings(key, value) {
  const cursor = currentCursor();
  settings = { ...settings, [key]: value };
  save(storage.settings, settings);
  measure(cursor);
}

function paintRange(id, unit) {
  $(`${id}-value`).textContent = `${$(id).value}${unit}`;
  fill($(id));
}

function applyRange({ id, key, unit }) {
  paintRange(id, unit);
  updateSettings(key, $(id).valueAsNumber);
}

function adjustSpeed(direction) {
  const speed = $('speed');
  const next = clamp(settings.speed + direction, Number(speed.min), Number(speed.max));
  if (next === settings.speed) return;
  speed.value = next;
  applyRange(speedRange);
}

for (const { id, key, unit } of ranges) {
  $(id).value = settings[key];
  paintRange(id, unit);
  $(id).addEventListener('input', () => applyRange({ id, key, unit }));
}
for (const [id, key] of switches) {
  $(id).checked = settings[key];
  $(id).addEventListener('change', () => updateSettings(key, $(id).checked));
}
for (const radio of document.querySelectorAll('input[name="align"]')) {
  radio.checked = radio.value === settings.align;
  radio.addEventListener('change', () => updateSettings('align', radio.value));
}

function markSwatches() {
  const color = speakerColors(current?.items ?? []).get($('speaker').value)?.toUpperCase();
  for (const swatch of $('swatches').children) swatch.setAttribute('aria-pressed', String(swatch.value === color));
}

function renderCharacters() {
  const names = [...speakerColors(current?.items ?? []).keys()];
  const previous = $('speaker').value;
  $('character-settings').hidden = names.length === 0;
  $('speaker').replaceChildren(...names.map((name) => new Option(name, name)));
  if (names.includes(previous)) $('speaker').value = previous;
  $('tint').value = current?.tint ?? 15;
  paintRange('tint', '%');
  markSwatches();
}

function saveCharacter(change) {
  if (!current) return false;
  let next = recentScripts();
  const source = next.find(({ id }) => id === current.id);
  if (!source) return false;
  const script = change(source);
  next = next.map((entry) => entry.id === script.id ? script : entry);
  if (!writeScripts(next)) {
    notify('인물 설정을 저장할 수 없어요. 브라우저 저장 공간을 확인해 주세요.');
    return false;
  }
  applyScript(script, currentCursor());
  return true;
}

for (const [name, color] of palette) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'swatch';
  button.value = color;
  button.title = name;
  button.setAttribute('aria-label', `${name} 색상`);
  button.style.setProperty('--swatch', color);
  button.addEventListener('click', () => {
    const speaker = $('speaker').value;
    saveCharacter((script) => ({ ...script, items: script.items.map((item) => item.type === '인물 대사' && speakerKey(item.speaker) === speaker ? { ...item, color } : item) }));
    markSwatches();
  });
  $('swatches').append(button);
}
$('speaker').addEventListener('change', markSwatches);
$('tint').addEventListener('input', () => {
  const tint = $('tint').valueAsNumber;
  if (!saveCharacter((script) => ({ ...script, tint }))) $('tint').value = current?.tint ?? 15;
  paintRange('tint', '%');
});

function saveScript(script) {
  const next = recentScripts();
  const index = next.findIndex(({ id }) => id === script.id);
  if (index >= 0) next[index] = script;
  else next.push(script);
  if (!writeScripts(next)) return false;
  selectScript(script);
  return true;
}

const showEditor = makeEditor((script) => {
  if (!saveScript(script)) return false;
  notify('대본을 저장했어요.');
  return true;
});

function editScript(script) {
  setClock(offsetAt(clock, view.offsets.at(-1)), false);
  showEditor(script);
}

$('new-script').addEventListener('click', () => editScript(null));
$('edit-script').addEventListener('click', () => editScript(current));
$('import-pdf').addEventListener('click', () => $('pdf-input').click());
$('pdf-input').addEventListener('change', async ({ target }) => {
  const [file] = target.files;
  target.value = '';
  if (!file) return;
  importBusy = true;
  updateEditingControls();
  notify('PDF에서 대본을 읽는 중이에요.', false);
  try {
    const { importPdf } = await import('./pdf.js');
    const { items, blankPages } = await importPdf(file);
    const title = file.name.replace(/\.pdf$/i, '').trim() || 'PDF 대본';
    const script = normalizeScript({ title, items });
    if (!script || !saveScript(script)) throw new Error('PDF 대본을 저장할 수 없어요. 브라우저 저장 공간을 확인해 주세요.');
    notify(blankPages ? `PDF 대본을 가져왔어요. 텍스트가 없는 페이지 ${blankPages}장은 제외했어요.` : 'PDF 대본을 가져왔어요.');
  } catch (error) {
    notify(error.message?.startsWith('Failed') ? 'PDF 읽기 모듈을 열지 못했어요. 패키지 설치 상태를 확인해 주세요.' : error.message || 'PDF를 가져오지 못했어요.');
  } finally {
    importBusy = false;
    updateEditingControls();
  }
});

$('remove-script').addEventListener('click', () => {
  if (!current) return;
  removing = current.id;
  $('delete-message').textContent = `‘${current.title}’ 대본을 삭제할까요?`;
  $('delete-dialog').returnValue = 'cancel';
  $('delete-dialog').showModal();
});
$('delete-dialog').addEventListener('close', () => {
  if ($('delete-dialog').returnValue !== 'delete') return;
  const next = recentScripts().filter(({ id }) => id !== removing);
  if (writeScripts(next)) selectScript(next[0] ?? null);
  else notify('대본을 삭제하지 못했어요. 브라우저 저장 공간을 확인해 주세요.');
});

$('backup').addEventListener('click', () => {
  const file = new Blob([JSON.stringify({ version: 1, scripts: recentScripts() }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'biblio-scripts.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
});
$('restore').addEventListener('click', () => $('restore-input').click());
$('restore-input').addEventListener('change', async ({ target }) => {
  const [file] = target.files;
  target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse((await file.text()).replace(/^\uFEFF/u, ''));
    const raw = Array.isArray(data) ? data : Array.isArray(data?.scripts) ? data.scripts : [data];
    const next = recentScripts();
    const incoming = scriptArray(raw).map((script) => ({ ...script, id: crypto.randomUUID() }));
    if (!incoming.length) throw new Error('가져올 대본을 찾지 못했어요. 비블리오 대본 JSON 파일을 선택해 주세요.');
    if (!writeScripts(next.concat(incoming))) throw new Error('대본을 저장할 수 없어요. 브라우저 저장 공간을 확인해 주세요.');
    selectScript(incoming[0]);
    notify(`대본 ${incoming.length}개를 가져왔어요.`);
  } catch (error) {
    notify(error instanceof SyntaxError ? '파일에서 대본을 읽지 못했어요. JSON 형식을 확인해 주세요.' : error.message);
  }
});

progress.addEventListener('input', () => {
  fill(progress);
  setClock(view.offsets.at(-1) * progress.valueAsNumber / 1000, clock.running);
});
play.addEventListener('click', togglePlayback);
$('previous').addEventListener('click', () => moveCue(-1));
$('next').addEventListener('click', () => moveCue(1));
$('rewind').addEventListener('click', () => setClock(0, false));
$('open-stage').addEventListener('click', toggleStage);

function toggleFocus() {
  const focused = $('workspace').classList.toggle('focus-mode');
  $('focus').setAttribute('aria-pressed', String(focused));
}
$('focus').addEventListener('click', toggleFocus);

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { notify('브라우저에서 전체 화면을 열 수 없어요.'); }
}
$('fullscreen').addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', () => { $('fullscreen').textContent = document.fullscreenElement ? '전체 화면 해제' : '전체 화면'; });

$('operator-view').addEventListener('wheel', (event) => {
  if (!current || event.ctrlKey) return;
  event.preventDefault();
  const multiplier = event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? view.element.clientHeight : 1;
  movePixels(event.deltaY * multiplier);
}, { passive: false });

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing || document.querySelector('dialog[open]')) return;
  if (event.target.closest('input, textarea, select, [contenteditable]')) return;
  if (event.repeat && [' ', 'f', 'F'].includes(event.key)) return;
  switch (event.key) {
    case ' ':
      if (event.target.closest('button, summary')) return;
      togglePlayback();
      break;
    case 'ArrowLeft': if (!event.repeat) previousFromKeyboard(); break;
    case 'ArrowRight': moveCue(1); break;
    case 'ArrowUp': adjustSpeed(1); break;
    case 'ArrowDown': adjustSpeed(-1); break;
    case 'Home': setClock(0, false); break;
    case 'f': case 'F': toggleFullscreen(); break;
    case 'Escape':
      if (!$('workspace').classList.contains('focus-mode') || document.fullscreenElement) return;
      toggleFocus();
      break;
    default: return;
  }
  event.preventDefault();
});

const resize = new ResizeObserver(() => measure(currentCursor()));
selectScript(current);
resize.observe(view.element);
resize.observe(preview.element);
fill(progress);
window.addEventListener('pagehide', () => { if (stageChannel) disconnectStage(true); });
window.addEventListener('storage', ({ key }) => {
  if (key !== storage.scripts) return;
  scripts = recentScripts();
  const selected = scripts.find(({ id }) => id === current?.id) ?? scripts[0] ?? null;
  if (selected?.id !== current?.id) selectScript(selected);
  else {
    applyScript(selected, currentCursor());
    $('script-title').textContent = selected?.title ?? '대본 없음';
    $('script-detail').textContent = selected ? scriptDescription(selected) : '';
    renderLibrary();
    renderCharacters();
  }
});
