import { MODULE_ORDER, MODULES, normalizePreset, paramsFor, formatParamValue } from './catalog.js';
import { toast, escapeHtml } from './ui.js';

const STORAGE_KEY = 'ge100-studio:ab:v1';
const refs = {};
let ab = { a: null, b: null };
let getPreset = () => null;
let applyPreset = () => {};

export function initAbCompare(options) {
  getPreset = options.getPreset;
  applyPreset = options.applyPreset;

  refs.modal = document.getElementById('abModal');
  refs.meta = document.getElementById('abMeta');
  refs.diff = document.getElementById('abDiff');
  refs.btnOpen = document.getElementById('btnAb');
  refs.btnClose = document.getElementById('abClose');
  refs.captureA = document.getElementById('abCaptureA');
  refs.captureB = document.getElementById('abCaptureB');
  refs.swap = document.getElementById('abSwap');
  refs.onlyDiff = document.getElementById('abOnlyDiff');
  refs.loadA = document.getElementById('abLoadA');
  refs.loadB = document.getElementById('abLoadB');

  if (!refs.modal) return;

  load();
  render();

  refs.btnOpen.addEventListener('click', open);
  refs.btnClose.addEventListener('click', close);
  refs.captureA.addEventListener('click', () => capture('a'));
  refs.captureB.addEventListener('click', () => capture('b'));
  refs.swap.addEventListener('click', swap);
  refs.onlyDiff.addEventListener('change', render);
  refs.loadA.addEventListener('click', () => loadSlot('a'));
  refs.loadB.addEventListener('click', () => loadSlot('b'));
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
    if (data?.a) ab.a = normalizePreset(data.a);
    if (data?.b) ab.b = normalizePreset(data.b);
  } catch {
    ab = { a: null, b: null };
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ab));
  } catch {
    // storage indisponível: segue sem persistir
  }
}

function open() {
  refs.modal.hidden = false;
  document.body.classList.add('modal-open');
  render();
  refs.btnClose.focus();
}

function close() {
  refs.modal.hidden = true;
  document.body.classList.remove('modal-open');
  refs.btnOpen.focus();
}

function capture(slot) {
  const current = getPreset();
  if (!current) return;

  ab[slot] = JSON.parse(JSON.stringify(current));
  persist();
  render();
  toast(`Preset atual capturado em ${slot.toUpperCase()}.`, 'success');
}

function swap() {
  if (!ab.a && !ab.b) {
    toast('Capture A e B antes de trocar.', 'error');
    return;
  }
  [ab.a, ab.b] = [ab.b, ab.a];
  persist();
  render();
  toast('A e B trocados.', 'success');
}

function loadSlot(slot) {
  if (!ab[slot]) return;
  applyPreset(ab[slot]);
  close();
  toast(`Preset ${slot.toUpperCase()} carregado.`, 'success');
}

function render() {
  refs.loadA.disabled = !ab.a;
  refs.loadB.disabled = !ab.b;

  refs.meta.textContent = ab.a && ab.b
    ? `A: ${ab.a.name} (${ab.a.slot}) · B: ${ab.b.name} (${ab.b.slot})`
    : 'Capture o preset atual em A e em B para comparar.';

  if (!ab.a || !ab.b) {
    refs.diff.innerHTML = `<p class="library-empty">${ab.a
      ? 'A capturado. Agora capture o preset atual em B.'
      : ab.b
        ? 'B capturado. Agora capture o preset atual em A.'
        : 'Nenhum preset capturado ainda. Monte um preset, capture em A, mude os ajustes e capture em B.'}</p>`;
    return;
  }

  const onlyDiff = refs.onlyDiff.checked;
  const rows = [];

  const expDiff = ab.a.exp !== ab.b.exp;
  if (!onlyDiff || expDiff) {
    rows.push(`<tr class="ab-module-row ${expDiff ? 'is-diff' : ''}">
      <td>PEDAL EXP</td>
      <td>${escapeHtml(ab.a.exp)}</td>
      <td>${escapeHtml(ab.b.exp)}</td>
    </tr>`);
  }

  for (const key of MODULE_ORDER) {
    const ma = ab.a.modules[key];
    const mb = ab.b.modules[key];
    const modDiff = ma.enabled !== mb.enabled || ma.type !== mb.type;
    const names = [...new Set([
      ...Object.keys(ma.params || {}),
      ...Object.keys(mb.params || {}),
    ])];
    const paramRows = [];
    let anyParamDiff = false;

    for (const name of names) {
      const va = ma.params?.[name];
      const vb = mb.params?.[name];
      const diff = va !== vb;
      if (diff) anyParamDiff = true;
      if (onlyDiff && !diff) continue;
      const param = paramsFor(key, ma.type).find((item) => item.name === name)
        || paramsFor(key, mb.type).find((item) => item.name === name);

      paramRows.push(`<tr class="${diff ? 'is-diff' : ''}">
        <td class="ab-param-name">${escapeHtml(name)}</td>
        <td>${va === undefined ? '—' : escapeHtml(formatParamValue(param, va))}</td>
        <td>${vb === undefined ? '—' : escapeHtml(formatParamValue(param, vb))}</td>
      </tr>`);
    }

    if (onlyDiff && !modDiff && !anyParamDiff) continue;

    rows.push(`<tr class="ab-module-row ${modDiff ? 'is-diff' : ''}">
      <td>${MODULES[key].label}</td>
      <td>${formatModule(ma)}</td>
      <td>${formatModule(mb)}</td>
    </tr>${paramRows.join('')}`);
  }

  if (!rows.length) {
    refs.diff.innerHTML = '<p class="library-empty">A e B estão idênticos.</p>';
    return;
  }

  refs.diff.innerHTML = `<table class="ab-table">
    <thead><tr>
      <th>Módulo / parâmetro</th>
      <th>A · ${escapeHtml(ab.a.name)} ${escapeHtml(ab.a.slot)}</th>
      <th>B · ${escapeHtml(ab.b.name)} ${escapeHtml(ab.b.slot)}</th>
    </tr></thead>
    <tbody>${rows.join('')}</tbody>
  </table>`;
}

function formatModule(mod) {
  return `<span class="${mod.enabled ? 'ab-on' : 'ab-off'}">${mod.enabled ? 'Ligado' : 'Desligado'}</span> · ${escapeHtml(mod.type)}`;
}
