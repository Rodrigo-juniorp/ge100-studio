import {
  MODULE_ORDER,
  MODULES,
  paramsFor,
  TEMPLATES,
  applyTemplate,
  normalizePreset,
  buildRecipe,
  buildRecipeText,
  clampParamValue,
  formatParamValue,
} from './catalog.js';
import { toast, download, escapeHtml, debounce, slugify, clamp } from './ui.js';
import { initLibrary } from './library.js';
import { initAbCompare } from './ab-compare.js';
import {
  AI_PROVIDERS,
  fetchVideoInfo,
  describeVideo,
  videoEmbed,
  generateLocal,
  generateRemote,
  loadAiSettings,
  saveAiSettings,
} from './ai-presets.js';
import {
  ANALYSIS_BANDS,
  analyzeAudioBlob,
  applyAudioAnalysis,
  captureTabAudio,
  describeAnalysis,
  analysisToJson,
} from './audio-analysis.js';

const STORAGE_KEY = 'ge100-studio:preset:v1';
const GUIDE_KEY = 'ge100-studio:guide:v1';
const STEPS = [...MODULE_ORDER, 'save'];
const refs = {};
let preset = loadPreset();
let guideIndex = 0;
let guideDone = new Set();
let aiSettings = loadAiSettings();
let audioAnalysis = null;
let audioBlob = null;
let audioLabel = '';
let capturedBlob = null;
let localMediaUrl = '';

const scheduleRecipe = debounce(() => renderRecipe(), 280);
const scheduleVideoPlayer = debounce(() => renderVideoPlayer(), 350);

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
  refs.aiVideoPlayer = document.getElementById('aiVideoPlayer');
  refs.aiVideoActions = document.getElementById('aiVideoActions');
  refs.aiVideoAnalyze = document.getElementById('aiVideoAnalyze');
  refs.aiMediaFile = document.getElementById('aiMediaFile');
  refs.aiCaptureAudio = document.getElementById('aiCaptureAudio');
  refs.aiAnalyzeAudio = document.getElementById('aiAnalyzeAudio');
  refs.aiMediaStatus = document.getElementById('aiMediaStatus');
  refs.aiMediaBars = document.getElementById('aiMediaBars');
  refs.aiMediaActions = document.getElementById('aiMediaActions');
  refs.aiDownloadAnalysis = document.getElementById('aiDownloadAnalysis');
  refs.aiDownloadCapture = document.getElementById('aiDownloadCapture');
  refs.aiClearAudio = document.getElementById('aiClearAudio');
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
  renderParamReference();
  // Grava já normalizado: presets antigos em 0-100 viram dB uma única vez.
  savePreset();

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

  setupMediaTools();
  refreshAiProvider();
}

/* ---------- player e análise de áudio ---------- */

function setupMediaTools() {
  refs.aiVideoUrl.addEventListener('input', scheduleVideoPlayer);
  refs.aiVideoUrl.addEventListener('blur', () => renderVideoPlayer());
  refs.aiMediaFile.addEventListener('change', onMediaFile);
  refs.aiCaptureAudio.addEventListener('click', onCaptureAudio);
  refs.aiVideoAnalyze.addEventListener('click', onVideoAnalyze);
  refs.aiAnalyzeAudio.addEventListener('click', () => {
    if (audioBlob) runAnalysis(audioBlob, audioLabel);
  });
  refs.aiDownloadAnalysis.addEventListener('click', downloadAnalysis);
  refs.aiDownloadCapture.addEventListener('click', () => {
    if (!capturedBlob) return;
    download('ge100-audio-da-aba.webm', capturedBlob, capturedBlob.type || 'audio/webm');
    toast('Gravação capturada salva em .webm.', 'success');
  });
  refs.aiClearAudio.addEventListener('click', clearAudio);
  renderVideoPlayer();
}

function clearAudio() {
  audioAnalysis = null;
  audioBlob = null;
  audioLabel = '';
  capturedBlob = null;
  refs.aiMediaBars.innerHTML = '';
  refs.aiMediaActions.hidden = true;
  refs.aiDownloadCapture.hidden = true;
  refs.aiAnalyzeAudio.disabled = true;
  refs.aiAnalyzeAudio.textContent = 'Analisar novamente';
  clearLocalMedia();

  if (refs.aiVideoUrl.value.trim()) {
    renderVideoPlayer();
  } else {
    refs.aiVideoPlayer.hidden = true;
    refs.aiVideoPlayer.innerHTML = '';
    if (refs.aiVideoActions) refs.aiVideoActions.hidden = true;
    if (refs.aiVideoAnalyze) refs.aiVideoAnalyze.disabled = true;
  }

  setMediaStatus('Nenhum áudio analisado ainda.');
}

function setMediaStatus(text, state = '') {
  if (!refs.aiMediaStatus) return;
  refs.aiMediaStatus.textContent = text;
  refs.aiMediaStatus.classList.toggle('is-ok', state === 'ok');
  refs.aiMediaStatus.classList.toggle('is-error', state === 'error');
}

function clearLocalMedia() {
  if (localMediaUrl) {
    URL.revokeObjectURL(localMediaUrl);
    localMediaUrl = '';
  }
}

function showLocalPlayer(blob, name = '') {
  clearLocalMedia();
  localMediaUrl = URL.createObjectURL(blob);
  const isVideo = (blob.type || '').startsWith('video')
    || /\.(mp4|webm|mov|mkv|m4v)$/i.test(name);
  refs.aiVideoPlayer.hidden = false;
  refs.aiVideoPlayer.innerHTML = isVideo
    ? `<video controls preload="metadata" src="${escapeHtml(localMediaUrl)}"></video>`
    : `<audio controls preload="metadata" src="${escapeHtml(localMediaUrl)}"></audio>`;
  if (refs.aiVideoActions) refs.aiVideoActions.hidden = false;
  if (refs.aiVideoAnalyze) refs.aiVideoAnalyze.disabled = false;
}

function renderVideoPlayer() {
  const box = refs.aiVideoPlayer;
  if (!box) return;

  const syncActions = () => {
    if (refs.aiVideoActions) refs.aiVideoActions.hidden = box.hidden;
    if (refs.aiVideoAnalyze) refs.aiVideoAnalyze.disabled = box.hidden;
  };

  const url = refs.aiVideoUrl.value.trim();
  if (!url) {
    if (!localMediaUrl) {
      box.hidden = true;
      box.innerHTML = '';
      syncActions();
    } else {
      syncActions();
    }
    return;
  }

  const embed = videoEmbed(url);
  if (embed?.embedUrl) {
    clearLocalMedia();
    const label = embed.provider === 'youtube' ? 'YouTube' : 'Vimeo';
    box.innerHTML = `<iframe src="${escapeHtml(embed.embedUrl)}" title="Player do vídeo (${label})" loading="lazy"
      allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
    box.hidden = false;
    syncActions();
    return;
  }

  if (embed?.url) {
    clearLocalMedia();
    box.innerHTML = `<div class="ai-video-fallback">Este site não permite player embutido.
      <a href="${escapeHtml(embed.url)}" target="_blank" rel="noopener">Abrir o vídeo em outra aba</a>.</div>`;
    box.hidden = false;
    if (refs.aiVideoActions) refs.aiVideoActions.hidden = true;
    if (refs.aiVideoAnalyze) refs.aiVideoAnalyze.disabled = true;
    return;
  }

  if (!localMediaUrl) {
    box.hidden = true;
    box.innerHTML = '';
  }
  syncActions();
}

function formatBytes(bytes) {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${bytes} B`;
}

async function onMediaFile() {
  const file = refs.aiMediaFile.files?.[0];
  if (!file) return;

  refs.aiVideoUrl.value = '';
  showLocalPlayer(file, file.name);
  setMediaStatus(`Carregado: ${file.name} (${formatBytes(file.size)}). Analisando...`);
  refs.aiMediaFile.value = '';
  await runAnalysis(file, file.name);
}

async function onCaptureAudio() {
  refs.aiCaptureAudio.disabled = true;
  refs.aiCaptureAudio.textContent = 'Capturando...';
  setMediaStatus('Preparando a captura...');

  try {
    const blob = await captureTabAudio(8, (message) => setMediaStatus(message));
    capturedBlob = blob;
    refs.aiDownloadCapture.hidden = false;
    refs.aiMediaActions.hidden = false;
    setMediaStatus('Captura concluída. Analisando o áudio...');
    await runAnalysis(blob, 'gravação da aba');
  } catch (err) {
    setMediaStatus(err?.message || String(err), 'error');
    toast('Captura de áudio não concluída.', 'error');
  } finally {
    refs.aiCaptureAudio.disabled = false;
    refs.aiCaptureAudio.textContent = 'Capturar áudio da aba';
  }
}

async function onVideoAnalyze() {
  const button = refs.aiVideoAnalyze;
  const embed = videoEmbed(refs.aiVideoUrl.value.trim());

  if (!embed?.embedUrl && !localMediaUrl) {
    toast('Cole um link do YouTube/Vimeo ou carregue um arquivo para analisar.', 'error');
    refs.aiVideoUrl.focus();
    return;
  }

  // Arquivo local: usa o áudio já carregado.
  if (!embed?.embedUrl) {
    if (!audioAnalysis && audioBlob) await runAnalysis(audioBlob, audioLabel || 'arquivo');
    if (audioAnalysis) {
      await generatePreset();
      toast('Efeito aplicado a partir do áudio analisado.', 'success');
    } else {
      toast('Carregue o arquivo de novo e tente outra vez.', 'error');
    }
    return;
  }

  button.disabled = true;
  button.textContent = 'Preparando...';

  try {
    setMediaStatus('Dê play no vídeo. Abrindo o seletor de aba — escolha ESTA aba e marque “compartilhar áudio da aba”.');
    startEmbeddedPlayback();
    await wait(1200);
    button.textContent = 'Gravando 10 s...';
    const blob = await captureTabAudio(10, (message) => setMediaStatus(message));
    capturedBlob = blob;
    refs.aiDownloadCapture.hidden = false;
    refs.aiMediaActions.hidden = false;
    await runAnalysis(blob, 'som do vídeo');

    if (audioAnalysis) {
      await generatePreset();
      setMediaStatus('Som do vídeo analisado e efeito aplicado. Confira a receita e o nome para salvar no pedal.', 'ok');
      toast('Efeito do vídeo aplicado — confira a receita para salvar no pedal.', 'success');
    } else {
      toast('Não consegui medir o som. Dê play no vídeo, aumente o volume e tente de novo.', 'error');
    }
  } catch (err) {
    setMediaStatus(err?.message || String(err), 'error');
    toast('Análise do vídeo não concluída.', 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Analisar som do vídeo e aplicar';
  }
}

function startEmbeddedPlayback() {
  const box = refs.aiVideoPlayer;
  const iframe = box?.querySelector('iframe');
  if (iframe?.contentWindow) {
    const src = iframe.getAttribute('src') || '';
    const post = (payload) => iframe.contentWindow.postMessage(JSON.stringify(payload), '*');
    if (src.includes('youtube')) post({ event: 'command', func: 'playVideo', args: [] });
    else if (src.includes('vimeo')) post({ method: 'play' });
    return true;
  }
  const media = box?.querySelector('video, audio');
  if (media) {
    media.play().catch(() => {});
    return true;
  }
  return false;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runAnalysis(blob, label) {
  audioBlob = blob;
  audioLabel = label || 'áudio';
  refs.aiAnalyzeAudio.disabled = true;
  refs.aiAnalyzeAudio.textContent = 'Analisando...';
  setMediaStatus(`Analisando ${audioLabel}...`);

  try {
    const analysis = await analyzeAudioBlob(blob);
    audioAnalysis = analysis;
    renderAnalysisBars(analysis);
    refs.aiMediaActions.hidden = false;
    refs.aiDownloadAnalysis.disabled = false;
    setMediaStatus(`${describeAnalysis(analysis)} Clique em “Gerar e aplicar” para montar o preset com esse áudio.`, 'ok');
    toast('Áudio analisado — gere o preset para aplicar os ajustes.', 'success');
  } catch (err) {
    audioAnalysis = null;
    refs.aiMediaBars.innerHTML = '';
    refs.aiMediaActions.hidden = !capturedBlob;
    setMediaStatus(`Falha na análise: ${err?.message || err}`, 'error');
    toast('Não foi possível analisar o áudio.', 'error');
  } finally {
    refs.aiAnalyzeAudio.disabled = !audioBlob;
    refs.aiAnalyzeAudio.textContent = 'Analisar novamente';
  }
}

function renderAnalysisBars(analysis) {
  const rows = ANALYSIS_BANDS.map((band, index) => {
    const rel = analysis.bandsRel[index];
    const width = clamp(Math.round(100 + rel * 6), 4, 100);
    return `<div class="band-row">
      <span>${band.label}</span>
      <div class="band-track"><div class="band-fill" style="width:${width}%"></div></div>
      <span class="band-value">${rel.toFixed(0)}</span>
    </div>`;
  }).join('');

  refs.aiMediaBars.innerHTML = `${rows}
    <div class="ai-analysis-meta">Centroide ${Math.round(analysis.centroid)} Hz ·
      crest ${analysis.crest.toFixed(1)} dB · RMS ${analysis.rmsDb.toFixed(1)} dBFS ·
      ${analysis.duration.toFixed(1)} s</div>`;
}

function downloadAnalysis() {
  if (!audioAnalysis) return;
  const payload = {
    app: 'GE100 Studio',
    generatedAt: new Date().toISOString(),
    source: audioLabel,
    audio: analysisToJson(audioAnalysis),
    preset: {
      name: preset.name,
      slot: preset.slot,
      exp: preset.exp,
      modules: preset.modules,
    },
  };
  download(`ge100-analise-${slugify(preset.name)}.json`, JSON.stringify(payload, null, 2));
  toast('Análise baixada em JSON.', 'success');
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

  const videoNote = ' O link do vídeo mostra o player e lê título/canal; use “Analisar som do vídeo e aplicar” para medir o áudio com um clique.';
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
  const audioLine = audioAnalysis
    ? `<div class="ai-video-info">${escapeHtml(describeAnalysis(audioAnalysis))}</div>`
    : '';
  const attemptedLine = result.attempted
    ? `<div class="ai-video-info">Tentativa: ${escapeHtml(AI_PROVIDERS[result.attempted]?.label || result.attempted)} — falhou; resultado final veio do modo offline.</div>`
    : '';
  refs.aiResult.innerHTML = `
    <div class="ai-source">${escapeHtml(used)}</div>
    ${attemptedLine}
    ${videoLine}
    ${audioLine}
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
  const typed = refs.aiPrompt.value.trim();
  const description = typed
    || (videoUrl ? 'Crie o efeito de guitarra do vídeo' : '')
    || (audioAnalysis ? 'Crie o efeito de guitarra do áudio analisado' : '');

  if (!description) {
    toast('Descreva o som, informe um link de vídeo ou analise um áudio.', 'error');
    refs.aiPrompt.focus();
    return;
  }

  persistAiKey();

  let videoNote = '';
  let videoHint = '';
  let videoTitle = '';
  const audioSeed = audioAnalysis ? audioNameSeed(audioAnalysis) : '';
  const audioHint = audioAnalysis
    ? `${describeAnalysis(audioAnalysis)} Bandas relativas ao pico: ${ANALYSIS_BANDS
      .map((band, index) => `${band.key} ${audioAnalysis.bandsRel[index].toFixed(1)} dB`)
      .join(', ')}.`
    : '';

  refs.aiGenerate.disabled = true;
  refs.aiGenerate.textContent = 'Gerando...';
  refs.aiResult.innerHTML = videoUrl
    ? '<p class="hint">Lendo o título do vídeo...</p>'
    : '<p class="hint">Montando o timbre...</p>';

  try {
    if (videoUrl) {
      try {
        const info = await fetchVideoInfo(videoUrl);
        videoNote = describeVideo(info);
        videoTitle = info?.title || '';
      } catch (err) {
        videoNote = `Link informado, mas não consegui ler o título (${err?.message || String(err)}).`;
      }
      videoHint = videoNote;
    }

    const nameSeed = typed || videoTitle || audioSeed;
    let result;
    if (aiSettings.provider === 'local') {
      result = generateLocal(description, preset, videoHint, nameSeed);
    } else {
      result = await generateRemote(description, {
        provider: aiSettings.provider,
        model: aiSettings.model,
        key: aiSettings.key.trim(),
        currentPreset: preset,
        videoHint,
        audioHint,
        nameHint: nameSeed,
      });
    }

    if (audioAnalysis) {
      applyAudioAnalysis(result.preset, audioAnalysis);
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
      const fallback = generateLocal(description, preset, videoHint, typed || videoTitle || audioSeed);
      if (audioAnalysis) applyAudioAnalysis(fallback.preset, audioAnalysis);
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

// Nome curto derivado das medidas reais quando o usuário não escreveu nada.
function audioNameSeed(a) {
  const air = (a.bandsRel[4] + a.bandsRel[5]) / 2;
  if (air > 3) return 'Tom brilhante';
  if (a.bandsRel[0] > 4) return 'Tom grave';
  return 'Tom medio';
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
        const value = clampParamValue(param, mod.params[param.name] ?? param.default);
        const label = formatParamValue(param, value);
        return `<div class="param">
          <div class="param-top">
            <span class="param-name">${escapeHtml(param.name)}</span>
            <span class="param-value">${escapeHtml(label)}</span>
          </div>
          <input type="range" min="${param.min}" max="${param.max}" step="${param.step}" value="${value}"
                 data-param="${escapeHtml(param.name)}" aria-label="${escapeHtml(param.name)}">
        </div>`;
      }).join('')
      : '<p class="param-empty">Sem parâmetros — controlado pelo pedal de expressão.</p>';

    const paramSummary = params.length
      ? `<p class="param-summary">Parâmetros do pedal: ${params.map((param) => `<b>${escapeHtml(param.name)}</b>`).join(' · ')}${key === 'eq' ? ' <span class="muted">(em dB — 0 = plano)</span>' : ''}</p>`
      : '<p class="param-summary">Parâmetros do pedal: nenhum — o pedal EXP controla a frequência central.</p>';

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
        ${paramSummary}
        <div class="params">${paramHtml}</div>
      </div>
    </article>`;
  }).join('');
}

function renderParamReference() {
  const box = document.getElementById('paramReference');
  if (!box) return;

  box.innerHTML = MODULE_ORDER.map((key) => {
    const meta = MODULES[key];
    const rows = meta.types.map((type) => {
      const params = paramsFor(key, type);
      const list = params.length
        ? params.map((param) => `<span class="param-chip">${escapeHtml(param.name)}</span>`).join('')
        : '<span class="muted">— o pedal EXP controla a frequência central</span>';
      return `<tr><td><strong>${escapeHtml(type)}</strong></td><td>${list}</td></tr>`;
    }).join('');

    const open = key === 'eq' || key === 'mod' || key === 'ds' ? ' open' : '';
    const header = key === 'eq' ? 'Parâmetros (dB: −12 a +12)' : 'Parâmetros (0–100)';
    const note = key === 'eq'
      ? '<p class="ref-note">No pedal o EQ é em dB: <b>0 = plano</b>, positivo realça e negativo corta a banda.</p>'
      : '';
    return `<details class="ref-module"${open}>
      <summary><b>${meta.label}</b> — ${escapeHtml(meta.title)} <span class="muted">${meta.types.length} tipos</span></summary>
      ${note}
      <table class="doc-table ref-table">
        <thead><tr><th>Tipo</th><th>${header}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </details>`;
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
      next[param.name] = clampParamValue(param, Number.isFinite(Number(current)) ? current : param.default);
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
  const param = paramsFor(key, preset.modules[key].type).find((item) => item.name === name);
  const value = clampParamValue(param, event.target.value);

  preset.modules[key].params[name] = value;

  const valueEl = event.target.closest('.param')?.querySelector('.param-value');
  if (valueEl) valueEl.textContent = formatParamValue(param, value);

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
      `<span>${escapeHtml(param.name)} <b>${escapeHtml(formatParamValue(param, mod.params[param.name] ?? param.default, { unit: true }))}</b></span>`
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
