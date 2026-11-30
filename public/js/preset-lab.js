import {
  MODULE_ORDER,
  MODULES,
  paramsFor,
  TEMPLATES,
  applyTemplate,
  normalizePreset,
  buildRecipe,
  buildRecipeText,
} from './catalog.js';
import { toast, download, escapeHtml, debounce, slugify } from './ui.js';
import { initLibrary } from './library.js';
import { initAbCompare } from './ab-compare.js';
import {
  AI_PROVIDERS,
  fetchVideoInfo,
  describeVideo,
  generateLocal,
  generateRemote,
  loadAiSettings,
  saveAiSettings,
} from './ai-presets.js';

const STORAGE_KEY = 'ge100-studio:preset:v1';
const GUIDE_KEY = 'ge100-studio:guide:v1';
const STEPS = [...MODULE_ORDER, 'save'];
const refs = {};
let preset = loadPreset();
let guideIndex = 0;
let guideDone = new Set();
let aiSettings = loadAiSettings();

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
  refs.btnGuide = document.getElementById('btnGuide');
  refs.btnCopy = document.getElementById('btnCopy');
  refs.modal = document.getElementById('guideModal');
  refs.guideBody = document.getElementById('guideBody');
  refs.guideMeta = document.getElementById('guideMeta');
  refs.guideBar = document.getElementById('guideBar');
  refs.guidePrev = document.getElementById('guidePrev');
  refs.guideDone = document.getElementById('guideDone');
  refs.guideClose = document.getElementById('guideClose');
  refs.aiProvider = document.getElementById('aiProvider');
  refs.aiModel = document.getElementById('aiModel');
  refs.aiModelField = document.getElementById('aiModelField');
  refs.aiKey = document.getElementById('aiKey');
  refs.aiKeyField = document.getElementById('aiKeyField');
  refs.aiKeyStatus = document.getElementById('aiKeyStatus');
  refs.aiKeyHelp = document.getElementById('aiKeyHelp');
  refs.aiVideoUrl = document.getElementById('aiVideoUrl');
  refs.aiPrompt = document.getElementById('aiPrompt');
  refs.aiGenerate = document.getElementById('aiGenerate');
  refs.aiResult = document.getElementById('aiResult');

  if (!refs.chain) return;

  setupAiGenerator();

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

  refs.btnGuide.addEventListener('click', openGuide);
  refs.btnCopy.addEventListener('click', copyRecipe);
  refs.guidePrev.addEventListener('click', prevGuide);
  refs.guideDone.addEventListener('click', advanceGuide);
  refs.guideClose.addEventListener('click', closeGuide);
  refs.modal.addEventListener('click', (event) => {
    if (event.target === refs.modal) closeGuide();
  });
  document.addEventListener('keydown', (event) => {
    if (refs.modal.hidden) return;
    if (event.key === 'Escape') closeGuide();
    if (event.key === 'ArrowLeft') prevGuide();
    if (event.key === 'ArrowRight') advanceGuide();
  });

  syncMeta();
  renderChain();
  renderRecipe();

  initLibrary({ getPreset: () => preset, applyPreset: applyPresetToEditor });
  initAbCompare({ getPreset: () => preset, applyPreset: applyPresetToEditor });
}

/* ---------- gerador de preset por descrição ---------- */

function setupAiGenerator() {
  refs.aiProvider.innerHTML = Object.entries(AI_PROVIDERS).map(([id, meta]) => (
    `<option value="${id}">${escapeHtml(meta.label)}</option>`
  )).join('');
  refs.aiProvider.value = AI_PROVIDERS[aiSettings.provider] ? aiSettings.provider : 'local';

  refs.aiProvider.addEventListener('change', () => {
    aiSettings.provider = refs.aiProvider.value;
    aiSettings.model = AI_PROVIDERS[aiSettings.provider].models[0]?.id || '';
    saveAiSettings(aiSettings);
    refreshAiProvider();
  });
  refs.aiModel.addEventListener('change', () => {
    aiSettings.model = refs.aiModel.value;
    saveAiSettings(aiSettings);
  });
  refs.aiKey.addEventListener('input', persistAiKey);
  refs.aiKey.addEventListener('change', persistAiKey);
  refs.aiKey.addEventListener('blur', persistAiKey);
  window.addEventListener('pagehide', persistAiKey);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) persistAiKey();
  });
  refs.aiGenerate.addEventListener('click', generatePreset);
  refs.aiResult.addEventListener('click', onAiResultClick);
  document.querySelectorAll('.ai-example').forEach((btn) => {
    btn.addEventListener('click', () => {
      refs.aiPrompt.value = btn.dataset.prompt || '';
      refs.aiPrompt.focus();
    });
  });

  refreshAiProvider();
}

// A chave é salva enquanto o usuário digita, não só quando o campo perde o foco.
function persistAiKey() {
  aiSettings.key = refs.aiKey.value.trim();
  saveAiSettings(aiSettings);
  updateKeyStatus();
}

function updateKeyStatus() {
  if (!refs.aiKeyStatus) return;
  const needsKey = Boolean(AI_PROVIDERS[aiSettings.provider]?.requiresKey);
  refs.aiKeyStatus.hidden = !needsKey;
  const saved = Boolean(aiSettings.key);
  refs.aiKeyStatus.textContent = saved ? 'Chave salva neste navegador ✓' : 'Chave não salva';
  refs.aiKeyStatus.classList.toggle('is-ok', saved);
}

function refreshAiProvider() {
  const meta = AI_PROVIDERS[aiSettings.provider] || AI_PROVIDERS.local;
  const online = Boolean(meta.endpoint);
  const needsKey = Boolean(meta.requiresKey);

  refs.aiModelField.hidden = !online;
  refs.aiKeyField.hidden = !needsKey;
  refs.aiModel.innerHTML = meta.models.map((model) => (
    `<option value="${escapeHtml(model.id)}">${escapeHtml(model.label)}</option>`
  )).join('');
  if (meta.models.some((model) => model.id === aiSettings.model)) {
    refs.aiModel.value = aiSettings.model;
  } else {
    aiSettings.model = meta.models[0]?.id || '';
  }
  refs.aiKey.value = aiSettings.key;
  updateKeyStatus();

  const videoNote = ' Se houver link de vídeo, usamos só o título e o canal, nunca o áudio.';
  if (!online) {
    refs.aiKeyHelp.innerHTML = 'Modo offline: reconhece artistas e estilos conhecidos e monta o preset por regras, sem internet e sem chave.' + videoNote;
  } else if (!needsKey) {
    refs.aiKeyHelp.innerHTML = 'IA real sem chave: a descrição é enviada ao OVHcloud (Europa). Limite gratuito de 2 requisições por minuto por IP.' + videoNote;
  } else {
    refs.aiKeyHelp.innerHTML = `A descrição é enviada diretamente ao provedor. A chave fica salva apenas neste navegador e nunca é enviada ao GitHub. <a href="${meta.keyUrl}" target="_blank" rel="noopener">Obter chave grátis</a>.` + videoNote;
  }
}

function renderAiResult(result, videoNote = '') {
  const chain = MODULE_ORDER.map((key) => {
    const mod = preset.modules[key];
    const label = mod.enabled ? escapeHtml(mod.type) : 'desligado';
    return `<span>${MODULES[key].label}: <b>${label}</b></span>`;
  }).join('');
  const used = result.source === 'local'
    ? 'IA usada: nenhuma — gerador offline por regras'
    : `IA usada: ${AI_PROVIDERS[result.source]?.label || result.source}${result.model ? ` · ${result.model}` : ''}`;
  const name = result.name || preset.name;
  const videoLine = videoNote ? `<div class="ai-video-info">${escapeHtml(videoNote)}</div>` : '';
  const attemptedLine = result.attempted
    ? `<div class="ai-video-info">Tentativa: ${escapeHtml(AI_PROVIDERS[result.attempted]?.label || result.attempted)} — falhou; resultado final veio do modo offline.</div>`
    : '';
  refs.aiResult.innerHTML = `
    <div class="ai-source">${escapeHtml(used)}</div>
    ${attemptedLine}
    ${videoLine}
    <div class="ai-name-row">
      <span>Nome para salvar no pedal:</span>
      <strong>${escapeHtml(name)}</strong>
      <span class="ai-name-slot">slot ${escapeHtml(preset.slot)}</span>
      <button class="btn small" id="aiCopyName" type="button" data-name="${escapeHtml(name)}">Copiar nome</button>
    </div>
    <p class="ai-explain">${escapeHtml(result.explanation)}</p>
    <div class="ai-chain-row">${chain}</div>`;
}

async function onAiResultClick(event) {
  const btn = event.target.closest('#aiCopyName');
  if (!btn) return;
  await copyText(btn.dataset.name || preset.name, 'Nome copiado. Cole no pedal ao salvar.');
}

async function generatePreset() {
  const videoUrl = refs.aiVideoUrl.value.trim();
  const description = refs.aiPrompt.value.trim()
    || (videoUrl ? 'Crie o efeito de guitarra do vídeo' : '');

  if (!description) {
    toast('Descreva o som ou informe um link de vídeo.', 'error');
    refs.aiPrompt.focus();
    return;
  }

  persistAiKey();

  let videoNote = '';
  let videoHint = '';

  refs.aiGenerate.disabled = true;
  refs.aiGenerate.textContent = 'Gerando...';
  refs.aiResult.innerHTML = videoUrl
    ? '<p class="hint">Lendo o título do vídeo...</p>'
    : '<p class="hint">Montando o timbre...</p>';

  try {
    if (videoUrl) {
      try {
        videoNote = describeVideo(await fetchVideoInfo(videoUrl));
      } catch (err) {
        videoNote = `Link informado, mas não consegui ler o título (${err?.message || String(err)}).`;
      }
      videoHint = videoNote;
    }

    let result;
    if (aiSettings.provider === 'local') {
      result = generateLocal(description, preset, videoHint);
    } else {
      result = await generateRemote(description, {
        provider: aiSettings.provider,
        model: aiSettings.model,
        key: aiSettings.key.trim(),
        currentPreset: preset,
        videoHint,
      });
    }
    applyPresetToEditor(result.preset);
    renderAiResult(result, videoNote);
    toast(`Preset "${result.name || preset.name}" gerado — nome pronto para salvar no pedal.`, 'success');
  } catch (err) {
    if (aiSettings.provider === 'local') {
      refs.aiResult.innerHTML = `<p class="warn">Falha: ${escapeHtml(err?.message || String(err))}</p>`;
      toast('Não foi possível gerar o preset.', 'error');
    } else {
      const reason = err?.message || String(err);
      const fallback = generateLocal(description, preset, videoHint);
      fallback.name = fallback.name || preset.name;
      fallback.attempted = aiSettings.provider;
      fallback.explanation = `IA indisponível (${reason}). Usei o gerador offline: ${fallback.explanation}`;
      applyPresetToEditor(fallback.preset);
      renderAiResult(fallback, videoNote);
      toast(`IA indisponível; preset offline "${fallback.name}" aplicado.`, 'error');
    }
  } finally {
    refs.aiGenerate.disabled = false;
    refs.aiGenerate.textContent = 'Gerar e aplicar';
  }
}

function applyPresetToEditor(raw) {
  preset = normalizePreset(raw);
  refs.templates.querySelectorAll('.template-btn').forEach((b) => b.classList.remove('is-active'));
  syncMeta();
  renderChain();
  renderRecipe(true);
  savePreset();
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
    applyPresetToEditor(JSON.parse(text));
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

/* ---------- modo programação ---------- */

function presetSignature() {
  return JSON.stringify(preset);
}

function loadGuideState() {
  guideDone = new Set();
  try {
    const raw = localStorage.getItem(GUIDE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data.signature === presetSignature() && Array.isArray(data.done)) {
      guideDone = new Set(data.done.filter((step) => STEPS.includes(step)));
    }
  } catch {
    // storage corrompido: começa do zero
  }
}

function saveGuideState() {
  try {
    localStorage.setItem(GUIDE_KEY, JSON.stringify({
      signature: presetSignature(),
      done: [...guideDone],
    }));
  } catch {
    // storage indisponível: segue sem persistir
  }
}

function openGuide() {
  loadGuideState();
  const next = STEPS.findIndex((step) => !guideDone.has(step));
  guideIndex = next >= 0 ? next : STEPS.length - 1;
  refs.modal.hidden = false;
  document.body.classList.add('modal-open');
  renderGuide();
  refs.guideClose.focus();
}

function closeGuide() {
  saveGuideState();
  refs.modal.hidden = true;
  document.body.classList.remove('modal-open');
  refs.btnGuide.focus();
}

function prevGuide() {
  if (guideIndex === 0) return;
  guideIndex -= 1;
  renderGuide();
}

function advanceGuide() {
  const step = STEPS[guideIndex];

  if (guideDone.has(step)) {
    if (guideIndex < STEPS.length - 1) {
      guideIndex += 1;
      renderGuide();
    } else {
      closeGuide();
    }
    return;
  }

  guideDone.add(step);
  saveGuideState();

  if (guideIndex < STEPS.length - 1) {
    guideIndex += 1;
    renderGuide();
    return;
  }

  renderGuide();
  toast(`Preset pronto! Agora grave no slot ${preset.slot}.`, 'success');
  setTimeout(closeGuide, 900);
}

function renderGuide() {
  const step = STEPS[guideIndex];
  const total = STEPS.length;
  const progress = Math.round((guideDone.size / total) * 100);

  refs.guideBar.style.width = `${progress}%`;
  refs.guideMeta.textContent = `${preset.name} · slot ${preset.slot} · ${guideDone.size}/${total} etapas concluídas`;

  if (step === 'save') {
    const chain = MODULE_ORDER.map((key) => {
      const mod = preset.modules[key];
      return `<span><b>${MODULES[key].label}</b> ${mod.enabled ? escapeHtml(mod.type) : 'desligado'}</span>`;
    }).join('');

    refs.guideBody.innerHTML = `
      <div class="guide-step">
        <div class="guide-step-head">
          <div class="module-badge">SAVE</div>
          <div>
            <strong>Gravar o preset no pedal</strong>
            <p class="sub">${escapeHtml(preset.name)} · slot ${escapeHtml(preset.slot)}</p>
          </div>
          ${guideDone.has(step) ? '<span class="guide-check">✓ concluído</span>' : ''}
        </div>
        <ol class="guide-list">
          <li>Pressione <code>SAVE</code>.</li>
          <li>Digite exatamente <b>${escapeHtml(preset.name)}</b> com <code>VALUE</code> e pressione <code>SAVE</code> de novo.</li>
          <li>Escolha o slot <b>${escapeHtml(preset.slot)}</b> e confirme.</li>
          <li>Em <code>PEDAL</code>, selecione <b>${escapeHtml(preset.exp)}</b> como alvo do pedal de expressão.</li>
          <li>Confira os LEDs: aceso = módulo ligado, apagado = desligado.</li>
        </ol>
        <div class="guide-summary">${chain}</div>
      </div>`;
  } else {
    const meta = MODULES[step];
    const mod = preset.modules[step];
    const params = paramsFor(step, mod.type);
    const paramChips = params.map((param) => (
      `<span>${escapeHtml(param.name)} <b>${mod.params[param.name] ?? param.default}</b></span>`
    )).join('');

    refs.guideBody.innerHTML = `
      <div class="guide-step">
        <div class="guide-step-head">
          <div class="module-badge ${meta.badge}">${meta.label}</div>
          <div>
            <strong>${meta.title}</strong>
            <p class="sub">${mod.enabled ? 'Ligado neste preset' : 'Desligado neste preset'}</p>
          </div>
          ${guideDone.has(step) ? '<span class="guide-check">✓ concluído</span>' : ''}
        </div>
        <ol class="guide-list">
          <li>Gire <code>MODE</code> até <b>${meta.label}</b>.</li>
          ${mod.enabled
            ? `<li>Gire <code>VALUE</code> e selecione <b>${escapeHtml(mod.type)}</b>.</li>`
            : '<li>Use <code>PATCH ▼</code> para deixar o módulo <b>desligado</b>.</li>'}
          ${mod.enabled && params.length
            ? `<li>Pressione <code>VALUE</code> e ajuste os parâmetros:
                <div class="guide-params">${paramChips}</div>
              </li>`
            : ''}
          <li>${mod.enabled ? 'Confirme que o LED do módulo está <b>aceso</b>.' : 'Confirme que o LED do módulo está <b>apagado</b>.'}</li>
        </ol>
      </div>`;
  }

  refs.guidePrev.disabled = guideIndex === 0;

  const isLast = guideIndex === total - 1;
  if (guideDone.has(step)) {
    refs.guideDone.textContent = isLast ? 'Concluído ✓' : 'Avançar ✓';
  } else {
    refs.guideDone.textContent = isLast ? 'Concluir preset' : 'Concluir e avançar';
  }
}

async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }

  toast(message, 'success');
}

async function copyRecipe() {
  await copyText(buildRecipeText(preset), 'Receita copiada. Cole no celular ou no bloco de notas.');
}
