import { MODULE_ORDER, MODULES, normalizePreset } from './catalog.js';
import { toast, download, escapeHtml } from './ui.js';

const STORAGE_KEY = 'ge100-studio:library:v1';
const refs = {};
let items = [];
let getPreset = () => null;
let applyPreset = () => {};

export function initLibrary(options) {
  getPreset = options.getPreset;
  applyPreset = options.applyPreset;

  refs.modal = document.getElementById('libraryModal');
  refs.list = document.getElementById('libraryList');
  refs.meta = document.getElementById('libraryMeta');
  refs.search = document.getElementById('librarySearch');
  refs.btnOpen = document.getElementById('btnLibrary');
  refs.btnSave = document.getElementById('librarySave');
  refs.btnExport = document.getElementById('libraryExport');
  refs.btnClose = document.getElementById('libraryClose');
  refs.fileImport = document.getElementById('libraryImport');

  if (!refs.modal) return;

  load();
  render();

  refs.btnOpen.addEventListener('click', open);
  refs.btnClose.addEventListener('click', close);
  refs.btnSave.addEventListener('click', saveCurrent);
  refs.btnExport.addEventListener('click', exportAll);
  refs.fileImport.addEventListener('change', importFile);
  refs.search.addEventListener('input', render);
  refs.list.addEventListener('click', onListClick);
  refs.modal.addEventListener('click', (event) => {
    if (event.target === refs.modal) close();
  });
  document.addEventListener('keydown', (event) => {
    if (refs.modal.hidden) return;
    if (event.key === 'Escape') close();
  });
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (Array.isArray(data)) {
      items = data.filter((item) => item && typeof item === 'object');
    }
  } catch {
    items = [];
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // storage indisponível: segue sem persistir
  }
}

function makeId() {
  if (window.crypto?.randomUUID) return crypto.randomUUID();
  return `p_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
}

function open() {
  refs.modal.hidden = false;
  document.body.classList.add('modal-open');
  refs.search.value = '';
  render();
  refs.btnClose.focus();
}

function close() {
  refs.modal.hidden = true;
  document.body.classList.remove('modal-open');
  refs.btnOpen.focus();
}

function saveCurrent() {
  const current = getPreset();
  if (!current) return;

  const snapshot = JSON.parse(JSON.stringify(current));
  const existing = items.find((item) => item.name === snapshot.name && item.slot === snapshot.slot);

  if (existing) {
    existing.exp = snapshot.exp;
    existing.modules = snapshot.modules;
    existing.savedAt = new Date().toISOString();
    toast('Preset atualizado na biblioteca.', 'success');
  } else {
    items.unshift({ id: makeId(), ...snapshot, savedAt: new Date().toISOString() });
    toast('Preset salvo na biblioteca.', 'success');
  }

  persist();
  render();
}

function exportAll() {
  if (!items.length) {
    toast('A biblioteca está vazia.', 'error');
    return;
  }

  const payload = {
    app: 'GE100 Studio',
    version: 1,
    exportedAt: new Date().toISOString(),
    presets: items,
  };

  download('ge100-biblioteca.json', JSON.stringify(payload, null, 2));
  toast('Backup da biblioteca baixado.', 'success');
}

async function importFile() {
  const file = refs.fileImport.files?.[0];
  if (!file) return;

  try {
    const parsed = JSON.parse(await file.text());
    const raw = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.presets)
        ? parsed.presets
        : [parsed];

    let added = 0;
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue;
      const preset = normalizePreset(entry);
      items.unshift({ id: makeId(), ...preset, savedAt: new Date().toISOString() });
      added += 1;
    }

    persist();
    render();
    toast(added ? `${added} preset(s) importados.` : 'Nenhum preset válido no arquivo.', added ? 'success' : 'error');
  } catch {
    toast('Arquivo JSON inválido.', 'error');
  } finally {
    refs.fileImport.value = '';
  }
}

function onListClick(event) {
  const btn = event.target.closest('[data-action]');
  if (!btn) return;

  const item = items.find((entry) => entry.id === btn.dataset.id);
  if (!item) return;

  const action = btn.dataset.action;

  if (action === 'load') {
    applyPreset(item);
    close();
    toast(`Preset "${item.name}" carregado.`, 'success');
    return;
  }

  if (action === 'duplicate') {
    items.unshift({
      ...JSON.parse(JSON.stringify(item)),
      id: makeId(),
      name: `${item.name} COPIA`.slice(0, 12),
      savedAt: new Date().toISOString(),
    });
    persist();
    render();
    toast('Preset duplicado.', 'success');
    return;
  }

  if (action === 'delete') {
    if (!window.confirm(`Excluir "${item.name}" da biblioteca?`)) return;
    items = items.filter((entry) => entry.id !== item.id);
    persist();
    render();
    toast('Preset excluído.', 'success');
  }
}

function render() {
  if (!refs.list) return;

  refs.meta.textContent = `${items.length} preset(s) na biblioteca`;

  const query = refs.search.value.trim().toLowerCase();
  const filtered = items
    .filter((item) => {
      if (!query) return true;
      const chain = MODULE_ORDER.map((key) => item.modules?.[key]?.type || '').join(' ');
      return `${item.name} ${item.slot} ${chain}`.toLowerCase().includes(query);
    })
    .sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));

  if (!filtered.length) {
    refs.list.innerHTML = `<p class="library-empty">${items.length
      ? 'Nenhum preset corresponde à busca.'
      : 'Biblioteca vazia. Monte um preset e clique em "Salvar preset atual".'}</p>`;
    return;
  }

  refs.list.innerHTML = filtered.map((item) => {
    const chain = MODULE_ORDER
      .map((key) => (item.modules?.[key]?.enabled ? MODULES[key].label : null))
      .filter(Boolean)
      .join(' → ') || 'todos os módulos desligados';
    const date = item.savedAt ? new Date(item.savedAt).toLocaleDateString('pt-BR') : '';

    return `<article class="library-item">
      <div class="library-info">
        <strong>${escapeHtml(item.name)}</strong>
        <div class="library-meta">
          <span class="lib-chip">${escapeHtml(item.slot)}</span>
          <span class="lib-chip">EXP: ${escapeHtml(item.exp)}</span>
          ${date ? `<span class="lib-chip">${date}</span>` : ''}
        </div>
        <div class="library-chain">${escapeHtml(chain)}</div>
      </div>
      <div class="library-actions">
        <button class="btn small primary" type="button" data-action="load" data-id="${item.id}">Carregar</button>
        <button class="btn small" type="button" data-action="duplicate" data-id="${item.id}">Duplicar</button>
        <button class="btn small" type="button" data-action="delete" data-id="${item.id}">Excluir</button>
      </div>
    </article>`;
  }).join('');
}
