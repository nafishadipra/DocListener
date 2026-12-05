import { annotationPageKey, indexPageText, type AnnotationAnchor } from './annotationAnchor';

interface Annotation {
  anchor: AnnotationAnchor;
  body: string;
  page: string;
}

const storagePrefix = 'doclistener.note.';
const highlightName = 'doclistener-notes';
const popoverStyles = `
  :host {
    all: initial;
    position: fixed;
    z-index: 2147483647;
    color-scheme: light;
    color: #172536;
    font: 14px/1.45 system-ui, sans-serif;
  }
  :host([hidden]) { display: none; }
  * { box-sizing: border-box; }
  .editor {
    width: min(320px, calc(100vw - 16px));
    max-height: calc(100vh - 16px);
    overflow: auto;
    padding: 14px;
    background: #fff;
    border: 1px solid #cbd5e1;
    border-radius: 12px;
    box-shadow: 0 6px 24px #0f172a30;
  }
  label { display: block; font-weight: 650; }
  blockquote {
    margin: 6px 0 10px;
    padding-left: 8px;
    border-left: 3px solid #f4bd42;
    overflow-wrap: anywhere;
    max-height: 5em;
    overflow: auto;
    white-space: pre-wrap;
  }
  textarea {
    width: 100%;
    min-height: 82px;
    resize: vertical;
    border: 1px solid #94a3b8;
    border-radius: 6px;
    padding: 8px;
    color: inherit;
    font: inherit;
  }
  .actions { display: flex; gap: 6px; justify-content: flex-end; margin-top: 8px; }
  button {
    border: 1px solid #cbd5e1;
    border-radius: 7px;
    padding: 6px 10px;
    background: #fff;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  button.primary { background: #17534c; border-color: #17534c; color: #fff; }
  button.delete { margin-right: auto; color: #9b2820; }
  button:disabled { opacity: .65; cursor: default; }
  :is(button, textarea):focus-visible { outline: 2px solid #16746b; outline-offset: 2px; }
  .error { margin: 4px 0 0; color: #9b2820; }
  .error:empty { display: none; }
`;

export function enableAnnotations(): void {
  const host = document.createElement('doclistener-annotations');
  host.hidden = true;
  const shadow = host.attachShadow({ mode: 'closed' });
  const uiSheet = new CSSStyleSheet();
  uiSheet.replaceSync(popoverStyles);
  shadow.adoptedStyleSheets = [uiSheet];

  const pageSheet = new CSSStyleSheet();
  pageSheet.replaceSync(`::highlight(${highlightName}) { background-color: #ffe08a; color: #2a2114; }`);
  document.adoptedStyleSheets.push(pageSheet);
  document.documentElement.append(host);

  let page = annotationPageKey(location.href);
  let notes: [string, Annotation][] = [];
  let highlights: { key: string; note: Annotation; range: Range }[] = [];
  let renderTimer = 0;
  let loadVersion = 0;
  let mode: 'selection' | 'editor' | null = null;

  function closePopover() {
    mode = null;
    host.hidden = true;
    shadow.replaceChildren();
  }

  function showAt(element: HTMLElement, rect: DOMRect, nextMode: typeof mode) {
    mode = nextMode;
    if (!host.isConnected) document.documentElement.append(host);
    shadow.replaceChildren(element);
    host.hidden = false;
    const width = host.offsetWidth;
    const height = host.offsetHeight;
    const top = rect.bottom + height + 8 <= innerHeight ? rect.bottom + 6 : rect.top - height - 6;
    host.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - width - 8))}px`;
    host.style.top = `${Math.max(8, Math.min(top, innerHeight - height - 8))}px`;
  }

  function button(label: string, className = '') {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.className = className;
    return element;
  }

  function openEditor(key: string, note: Annotation, rect: DOMRect) {
    const editor = document.createElement('form');
    editor.className = 'editor';
    const label = document.createElement('label');
    label.htmlFor = 'note';
    label.textContent = 'DocListener note';
    const quote = document.createElement('blockquote');
    quote.textContent = note.anchor.quote;
    const input = document.createElement('textarea');
    input.id = 'note';
    input.value = note.body;
    input.placeholder = 'Write a note…';
    input.required = true;
    const error = document.createElement('p');
    error.className = 'error';
    error.setAttribute('role', 'alert');
    const actions = document.createElement('div');
    actions.className = 'actions';
    const remove = button('Delete', 'delete');
    const cancel = button('Cancel');
    const save = button('Save', 'primary');
    save.type = 'submit';
    if (note.body) actions.append(remove);
    actions.append(cancel, save);
    editor.append(label, quote, input, error, actions);

    async function persist(change: () => Promise<void>) {
      input.readOnly = true;
      remove.disabled = cancel.disabled = save.disabled = true;
      try {
        await change();
        if (editor.isConnected) closePopover();
      } catch {
        error.textContent = 'Couldn’t update this note. Try again.';
        input.readOnly = false;
        remove.disabled = cancel.disabled = save.disabled = false;
      }
    }

    editor.addEventListener('submit', (event) => {
      event.preventDefault();
      const body = input.value.trim();
      if (body && !save.disabled) {
        void persist(() => chrome.storage.local.set({ [key]: { ...note, body } }));
      }
    });
    remove.addEventListener('click', () => void persist(() => chrome.storage.local.remove(key)));
    cancel.addEventListener('click', closePopover);
    editor.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !cancel.disabled) {
        event.stopPropagation();
        closePopover();
      }
    });

    getSelection()?.removeAllRanges();
    showAt(editor, rect, 'editor');
    input.focus({ preventScroll: true });
  }

  function redraw() {
    const currentPage = annotationPageKey(location.href);
    if (currentPage !== page) {
      page = currentPage;
      closePopover();
    }
    const pageNotes = notes.filter(([, note]) => note.page === page);
    highlights = [];
    if (document.body && pageNotes.length) {
      const index = indexPageText(document.body);
      for (const [key, note] of pageNotes) {
        const range = index.resolve(note.anchor);
        if (range) highlights.push({ key, note, range });
      }
    }
    if (highlights.length) {
      CSS.highlights.set(highlightName, new Highlight(...highlights.map(({ range }) => range)));
    } else {
      CSS.highlights.delete(highlightName);
    }
  }

  function scheduleRedraw() {
    if (renderTimer || (!notes.length && annotationPageKey(location.href) === page)) return;
    renderTimer = window.setTimeout(() => {
      renderTimer = 0;
      redraw();
    }, 120);
  }

  async function loadNotes() {
    const version = ++loadVersion;
    try {
      const stored = await chrome.storage.local.get(null);
      if (version !== loadVersion) return;
      notes = Object.entries(stored).filter(([key]) => key.startsWith(storagePrefix));
      redraw();
    } catch {
      // The extension may have been reloaded while this tab was open.
    }
  }

  function offerNote() {
    if (mode === 'editor') return;
    const selection = getSelection();
    if (!selection?.rangeCount || selection.isCollapsed || !selection.toString().trim()) {
      if (mode === 'selection') closePopover();
      return;
    }
    const range = selection.getRangeAt(0).cloneRange();
    const selectedPage = annotationPageKey(location.href);
    const anchor = document.body?.contains(range.commonAncestorContainer)
      ? indexPageText(document.body).capture(range)
      : null;
    if (!anchor) {
      if (mode === 'selection') closePopover();
      return;
    }
    const rect = range.getClientRects();
    const lastLine = rect[rect.length - 1];
    if (!lastLine) return;

    const existing = selectedPage === page && highlights.find((entry) =>
      range.compareBoundaryPoints(Range.START_TO_START, entry.range) === 0
      && range.compareBoundaryPoints(Range.END_TO_END, entry.range) === 0,
    );
    const add = button(existing ? 'Open note' : 'Add note', 'primary');
    add.addEventListener('pointerdown', (event) => event.preventDefault());
    add.addEventListener('click', () => {
      if (annotationPageKey(location.href) !== selectedPage || range.toString() !== anchor.quote) {
        closePopover();
        return;
      }
      if (existing) {
        openEditor(existing.key, existing.note, lastLine);
        return;
      }
      const id = [...crypto.getRandomValues(new Uint32Array(4))].map((value) => value.toString(16).padStart(8, '0')).join('');
      openEditor(storagePrefix + id, { anchor, body: '', page: selectedPage }, lastLine);
    });
    showAt(add, lastLine, 'selection');
  }

  document.addEventListener('pointerup', (event) => {
    if (event.target !== host && event.button === 0) offerNote();
  });
  document.addEventListener('keyup', (event) => {
    if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End') offerNote();
    if (event.key === 'Escape' && mode === 'selection') closePopover();
  });
  document.addEventListener('selectionchange', () => {
    if (mode === 'selection' && getSelection()?.isCollapsed && shadow.activeElement === null) closePopover();
  });

  document.addEventListener('click', (event) => {
    if (event.target === host || mode === 'editor' || event.defaultPrevented || event.button !== 0
      || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey
      || getSelection()?.isCollapsed === false || !highlights.length
      || annotationPageKey(location.href) !== page) return;
    const caret = document.caretRangeFromPoint(event.clientX, event.clientY);
    if (!caret) return;

    for (const { key, note, range } of highlights) {
      if (range.startContainer.getRootNode() !== caret.startContainer.getRootNode()
        || range.comparePoint(caret.startContainer, caret.startOffset) !== 0) continue;
      const rect = Array.from(range.getClientRects()).find(({ left, right, top, bottom }) =>
        event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom,
      );
      if (!rect) continue;
      event.preventDefault();
      openEditor(key, note, rect);
      return;
    }
  }, true);

  window.addEventListener('scroll', () => {
    if (mode === 'selection') closePopover();
  }, { capture: true, passive: true });
  window.addEventListener('resize', () => {
    if (mode === 'selection') closePopover();
  });

  new MutationObserver(scheduleRedraw).observe(document.documentElement, {
    childList: true,
    characterData: true,
    subtree: true,
  });
  window.addEventListener('popstate', redraw);
  window.addEventListener('hashchange', redraw);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some((key) => key.startsWith(storagePrefix))) {
      void loadNotes();
    }
  });
  void loadNotes();
}
