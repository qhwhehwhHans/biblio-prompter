import { PromptView, cursorAt, offsetAt, offsetFor } from './prompt.js';
import { defaults } from './scripts.js';

const view = new PromptView(document.getElementById('stage-view'), { mirrored: true });
const status = document.getElementById('stage-connection');
const key = location.hash.slice(1);
const channel = key.startsWith('biblio-stage-') ? new BroadcastChannel(key) : null;
let settings = defaults;
let script = null;
let scriptRevision;
let offsets = [0];
let clock = { offset: 0, time: Date.now(), running: false, speed: settings.speed };
let animation = 0;

function draw() {
  const limit = offsets.at(-1);
  const offset = offsetAt(clock, limit);
  view.paint(offsetFor(view.offsets, cursorAt(offsets, offset)));
  if (clock.running && offset < limit && !animation) {
    animation = requestAnimationFrame(() => { animation = 0; draw(); });
  }
}

view.setScript(script);
view.measure(settings);
const resize = new ResizeObserver(() => { view.measure(settings); draw(); });
resize.observe(view.element);

if (channel) {
  channel.addEventListener('message', ({ data }) => {
    if (data?.type === 'layout') {
      settings = data.settings;
      offsets = data.offsets;
      clock = data.clock;
      // A resize or a text setting changes geometry without changing the script.
      if (data.scriptRevision !== scriptRevision) {
        scriptRevision = data.scriptRevision;
        script = data.script;
        view.setScript(script);
      }
      view.measure(settings);
      status.textContent = script ? '' : '선택된 대본 없음';
      draw();
    } else if (data?.type === 'clock') {
      clock = data.clock;
      draw();
    } else if (data?.type === 'disconnect') {
      clock.running = false;
      script = null;
      view.setScript(null);
      view.measure(settings);
      status.textContent = '무대 연결이 종료됐어요.';
    }
  });
  channel.postMessage({ type: 'ready' });
} else status.textContent = '조작 화면에서 무대 열기를 선택하세요.';

async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { status.textContent = '브라우저에서 전체 화면을 열 수 없어요.'; }
}

document.getElementById('stage-fullscreen').addEventListener('click', fullscreen);
const commands = new Map([
  [' ', 'play'], ['Home', 'rewind'], ['ArrowLeft', 'previous'], ['ArrowRight', 'next'],
  ['ArrowUp', 'speed-up'], ['ArrowDown', 'speed-down'],
]);
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
  if (event.key.toLowerCase() === 'f' && !event.repeat) {
    event.preventDefault();
    fullscreen();
  } else if (channel && commands.has(event.key) && !(event.key === ' ' && (event.repeat || event.target.closest('button')))) {
    event.preventDefault();
    if (event.repeat && event.key === 'ArrowLeft') return;
    channel.postMessage({ type: 'command', command: commands.get(event.key) });
  }
});
