import { normalizeScript, rowTypes, speakerColors, speakerKey } from './scripts.js';

export function makeEditor(save) {
  const dialog = document.querySelector('#script-editor');
  const form = document.querySelector('#editor-form');
  const heading = document.querySelector('#editor-title');
  const title = document.querySelector('#edit-title');
  const body = document.querySelector('#edit-body');
  const bodyField = document.querySelector('#edit-body-field');
  const review = document.querySelector('#review');
  const messages = document.querySelector('#review-message');
  const rows = document.querySelector('#review-rows');
  const error = document.querySelector('#editor-error');
  let previous;
  let structured = false;

  function addRow(item = { type: '그외', speaker: '', text: '' }) {
    const row = document.createElement('div');
    row.className = 'review-row';
    const type = document.createElement('select');
    type.setAttribute('aria-label', '행 구분');
    for (const label of rowTypes) type.add(new Option(label, label));
    type.value = item.type;
    const speaker = document.createElement('input');
    speaker.placeholder = '인물';
    speaker.setAttribute('aria-label', '인물');
    speaker.value = item.speaker;
    const text = document.createElement('textarea');
    text.rows = 1;
    text.setAttribute('aria-label', '대사 또는 장면 내용');
    text.value = item.text;
    const remove = document.createElement('button');
    remove.className = 'button quiet icon-only';
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', '이 행 빼기');
    remove.addEventListener('click', () => row.remove());
    row.append(type, speaker, text, remove);
    rows.append(row);
    return text;
  }

  document.querySelector('#review-add').addEventListener('click', () => addRow().focus());
  for (const id of ['editor-close', 'editor-cancel']) document.getElementById(id).addEventListener('click', () => dialog.close());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const colors = speakerColors(previous?.items ?? []);
    const items = structured ? [...rows.children].map((row) => {
      const [type, speaker, text] = row.children;
      return { type: type.value, speaker: speaker.value, text: text.value, color: colors.get(speakerKey(speaker.value)) };
    }) : [];
    const script = normalizeScript({ id: previous?.id, title: title.value, body: structured ? '' : body.value, items, tint: previous?.tint });
    if (!script) {
      error.textContent = '제목과 읽을 내용을 입력해 주세요.';
      error.hidden = false;
      return;
    }
    if (save(script)) dialog.close();
    else {
      error.textContent = '브라우저에 대본을 저장할 수 없어요. 저장 공간을 확인해 주세요.';
      error.hidden = false;
    }
  });

  return function openEditor(script, imported) {
    previous = script;
    const items = imported?.items ?? script?.items ?? [];
    structured = items.length > 0;
    heading.textContent = structured ? '대본 분류 확인' : script ? '대본 편집' : '새 대본';
    title.value = imported?.title ?? script?.title ?? '';
    body.value = script?.body ?? '';
    bodyField.hidden = structured;
    review.hidden = !structured;
    error.hidden = true;
    rows.replaceChildren();
    for (const item of items) addRow(item);
    messages.textContent = imported?.blankPages ? `텍스트가 없는 페이지 ${imported.blankPages}장을 제외했어요. 분류 결과를 확인해 주세요.` : '';
    messages.hidden = !messages.textContent;
    dialog.showModal();
    title.focus();
  };
}
