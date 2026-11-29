import {
  MODULE_ORDER,
  MODULES,
  paramsFor,
  TEMPLATES,
  applyTemplate,
  normalizePreset,
  buildRecipe,
} from './catalog.js';
import { toast, download, escapeHtml, debounce, slugify } from './ui.js';

const STORAGE_KEY = 'ge100-studio:preset:v1';
const refs = {};
let preset = loadPreset();

const scheduleRecipe = debounce(() => renderRecipe(), 280);

function loadPreset() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizePreset(JSON.parse(raw));
  } catch {
    // ignora storage corrompido
  }
  return applyTemplate(TEMPLATES.find((t) => t.id === 'rock'));
}

function savePreset() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preset));
  } catch {
    // storage cheio/indisponível: segue sem salvar
  }
}

function commit({ recipe = false } = {}) {
  savePreset();
  if (recipe) scheduleRecipe();
}

export function initPresetLab() {
  refs.chain = document.getElementById('chain');
  refs.templates = document.getElementById('templates');
  refs.name = document.getElementById('presetName');
  refs.slot = document.getElementById('presetSlot');
  refs.exp = document.getElementById('presetExp');
  refs.recipe = document.getElementById('recipe');
  refs.btnRecipe = document.getElementById('btnRecipe');
  refs.btnSave = document.getElementById('btnSave');
  refs.fileLoad = document.getElementById('fileLoad');
  refs.btnPrint = document.getElementById('btnPrint');

  if (!refs.chain) return;

  for (let i = 1; i <= 80; i += 1) {
    const value = `U${String(i).padStart(2, '0')}`;
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    refs.slot.appendChild(option);
  }

  refs.templates.innerHTML = TEMPLATES.map((t) => (
    `<button class="template-btn" type="button" data-template="${t.id}">${t.label}</button>`
  )).join('');

  refs.templates.addEventListener('click', onTemplateClick);
  refs.chain.addEventListener('change', onChainChange);
  refs.chain.addEventListener('input', onParamInput);

  refs.name.addEventListener('input', () => {
    preset.name = refs.name.value.toUpperCase().slice(0, 12);
    commit({ recipe: true });
  });
  refs.name.addEventListener('blur', () => { refs.name.value = preset.name; });

  refs.slot.addEventListener('change', () => {
    preset.slot = refs.slot.value;
    commit({ recipe: true });
  });
  refs.exp.addEventListener('change', () => {
    preset.exp = refs.exp.value;
    commit({ recipe: true });
  });

  refs.btnRecipe.addEventListener('click', () => {
    renderRecipe(true);
    toast('Receita atualizada.', 'success');
  });

  refs.btnSave.addEventListener('click', () => {
    download(`${slugify(preset.name)}.json`, JSON.stringify(preset, null, 2));
    toast('Preset salvo em JSON.', 'success');
  });

  refs.fileLoad.addEventListener('change', onFileLoad);

  refs.btnPrint.addEventListener('click', () => {
    renderRecipe(true);
    setTimeout(() => window.print(), 60);
  });

  syncMeta();
  renderChain();
  renderRecipe();
}

function syncMeta() {
  refs.name.value = preset.name;
  refs.slot.value = preset.slot;
  refs.exp.value = preset.exp;
}

function renderChain() {
  refs.chain.innerHTML = MODULE_ORDER.map((key) => {
    const meta = MODULES[key];
    const mod = preset.modules[key];
    const params = paramsFor(key, mod.type);

    const paramHtml = params.length
      ? params.map((param) => {
        const value = mod.params[param.name] ?? param.default;
        return `<div class="param">
          <div class="param-top">
            <span class="param-name">${escapeHtml(param.name)}</span>
            <span class="param-value">${value}</span>
          </div>
          <input type="range" min="0" max="100" step="1" value="${value}"
                 data-param="${escapeHtml(param.name)}" aria-label="${escapeHtml(param.name)}">
        </div>`;
      }).join('')
      : '<p class="param-empty">Sem parâmetros — controlado pelo pedal de expressão.</p>';

    const options = meta.types.map((type) => (
      `<option value="${escapeHtml(type)}" ${type === mod.type ? 'selected' : ''}>${escapeHtml(type)}</option>`
    )).join('');

    return `<article class="module-card ${mod.enabled ? '' : 'is-off'}" data-module="${key}">
      <div class="module-head">
        <div class="module-badge ${meta.badge}">${meta.label}</div>
        <div class="module-title">
          <strong>${meta.title}</strong>
          <span>${escapeHtml(mod.type)} · ${meta.hint}</span>
        </div>
        <label class="switch" title="Ligar/desligar ${meta.title}">
          <input type="checkbox" data-toggle ${mod.enabled ? 'checked' : ''} aria-label="Ligar ${meta.title}">
          <span></span>
        </label>
      </div>
      <div class="module-body">
        <div class="type-row">
          <label>Tipo</label>
          <select data-type>${options}</select>
        </div>
        <div class="params">${paramHtml}</div>
      </div>
    </article>`;
  }).join('');
}

function onTemplateClick(event) {
  const btn = event.target.closest('[data-template]');
  if (!btn) return;
  const template = TEMPLATES.find((t) => t.id === btn.dataset.template);
  if (!template) return;

  preset = applyTemplate(template);

  refs.templates.querySelectorAll('.template-btn').forEach((b) => {
    b.classList.toggle('is-active', b === btn);
  });

  syncMeta();
  renderChain();
  renderRecipe(true);
  savePreset();
  toast(`Template "${template.label}" aplicado.`, 'success');
}

function onChainChange(event) {
  const card = event.target.closest('.module-card');
  if (!card) return;
  const key = card.dataset.module;
  const mod = preset.modules[key];

  if (event.target.matches('[data-toggle]')) {
    mod.enabled = event.target.checked;
    card.classList.toggle('is-off', !mod.enabled);
    commit({ recipe: true });
    return;
  }

  if (event.target.matches('[data-type]')) {
    const type = event.target.value;
    mod.type = type;
    const next = {};
    for (const param of paramsFor(key, type)) {
      const current = mod.params?.[param.name];
      next[param.name] = Number.isFinite(Number(current)) ? Number(current) : param.default;
    }
    mod.params = next;
    renderChain();
    commit({ recipe: true });
  }
}

function onParamInput(event) {
  if (!event.target.matches('[data-param]')) return;
  const card = event.target.closest('.module-card');
  if (!card) return;
  const key = card.dataset.module;
  const name = event.target.dataset.param;
  const value = Number(event.target.value);

  preset.modules[key].params[name] = value;

  const valueEl = event.target.closest('.param')?.querySelector('.param-value');
  if (valueEl) valueEl.textContent = String(value);

  commit({ recipe: true });
}

async function onFileLoad() {
  const file = refs.fileLoad.files?.[0];
  if (!file) return;

  try {
    const text = await file.text();
    preset = normalizePreset(JSON.parse(text));
    refs.templates.querySelectorAll('.template-btn').forEach((b) => b.classList.remove('is-active'));
    syncMeta();
    renderChain();
    renderRecipe(true);
    savePreset();
    toast(`Preset "${preset.name}" carregado.`, 'success');
  } catch {
    toast('Arquivo JSON inválido.', 'error');
  } finally {
    refs.fileLoad.value = '';
  }
}

function renderRecipe(scrollTop = false) {
  refs.recipe.innerHTML = buildRecipe(preset);
  if (scrollTop) refs.recipe.scrollTop = 0;
}
