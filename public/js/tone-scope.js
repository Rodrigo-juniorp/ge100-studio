import { toast, clamp, escapeHtml } from './ui.js';

const BANDS = [
  { key: 'low', label: 'Grave', range: [60, 160] },
  { key: 'lowmid', label: 'Médio-baixo', range: [160, 400] },
  { key: 'mid', label: 'Médio', range: [400, 1000] },
  { key: 'highmid', label: 'Médio-alto', range: [1000, 3000] },
  { key: 'presence', label: 'Presença', range: [3000, 6000] },
  { key: 'high', label: 'Agudos', range: [6000, 12000] },
];

const TARGETS = {
  clean: { low: -2, lowmid: -1, mid: 0, highmid: 1, presence: 1, high: 0 },
  blues: { low: -2, lowmid: 1, mid: 2, highmid: 1, presence: 0, high: -1 },
  rock: { low: 0, lowmid: 1, mid: 0, highmid: 2, presence: 2, high: 0 },
  metal: { low: 2, lowmid: 0, mid: -2, highmid: 1, presence: 2, high: 1 },
  lead: { low: -1, lowmid: 1, mid: 3, highmid: 2, presence: 1, high: 0 },
};

const BAND_TEXT = {
  low: {
    hi: 'Corte o grave: AMP Low ↓ e/ou EQ 160 ↓.',
    lo: 'Reforce o grave: AMP Low ↑ e/ou EQ 160 ↑.',
  },
  lowmid: {
    hi: 'Corte 160–400 Hz: EQ 160 ↓ e/ou AMP Low ↓.',
    lo: 'Reforce 160–400 Hz: EQ 160 ↑.',
  },
  mid: {
    hi: 'Corte os médios: EQ 800 ↓.',
    lo: 'Reforce os médios: EQ 800 ↑.',
  },
  highmid: {
    hi: 'Corte 1–3 kHz: EQ 800 ↓ e/ou AMP High ↓.',
    lo: 'Reforce 1–3 kHz: EQ 800 ↑.',
  },
  presence: {
    hi: 'Corte a presença: AMP High ↓ e/ou EQ 3.2K ↓.',
    lo: 'Abra a presença: AMP High ↑ e/ou EQ 3.2K ↑.',
  },
  high: {
    hi: 'Corte os agudos: AMP High ↓ e/ou EQ 3.2K ↓.',
    lo: 'Abra os agudos: AMP High ↑ e/ou EQ 3.2K ↑.',
  },
};

let W = 1200;
let H = 360;

const refs = {};
let ctx = null;
let stream = null;
let source = null;
let analyser = null;
let raf = 0;
let running = false;
let freqData = null;
let timeData = null;
let rmsHistory = [];
let lastUi = 0;
let snapshotFrames = null;
let snapshotTimer = 0;
let recorder = null;
let recChunks = [];
let recTimer = 0;
let testCtx = null;

export function initToneScope() {
  refs.canvas = document.getElementById('spectrum');
  refs.input = document.getElementById('inputDevice');
  refs.output = document.getElementById('outputDevice');
  refs.refresh = document.getElementById('refreshDevices');
  refs.grant = document.getElementById('grantMic');
  refs.inputHelp = document.getElementById('inputHelp');
  refs.start = document.getElementById('startAudio');
  refs.stop = document.getElementById('stopAudio');
  refs.snapshot = document.getElementById('snapshot');
  refs.record = document.getElementById('recordBtn');
  refs.advice = document.getElementById('advice');
  refs.target = document.getElementById('targetStyle');
  refs.hint = document.getElementById('scopeHint');
  refs.audioStatus = document.getElementById('audioStatus');
  refs.volume = document.getElementById('testVolume');
  refs.volumeOut = document.getElementById('testVolumeOut');

  if (!refs.canvas) return;

  setupCanvas();
  refreshDevices();

  refs.refresh.addEventListener('click', refreshDevices);
  if (refs.grant) refs.grant.addEventListener('click', grantMic);
  refs.start.addEventListener('click', startAudio);
  refs.stop.addEventListener('click', stopAudio);
  refs.snapshot.addEventListener('click', snapshotNow);
  refs.record.addEventListener('click', recordFiveSeconds);

  document.querySelectorAll('[data-test]').forEach((btn) => {
    btn.addEventListener('click', () => playTest(btn.dataset.test));
  });

  refs.volume.addEventListener('input', () => {
    refs.volumeOut.textContent = refs.volume.value;
  });

  window.addEventListener('resize', setupCanvas);
  drawIdle();
}

function setupCanvas() {
  const canvas = refs.canvas;
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssWidth = canvas.clientWidth || 1200;
  W = Math.max(320, Math.round(cssWidth));
  H = Math.round(Math.max(260, Math.min(420, W * 0.3)));
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!running) drawIdle();
}

const LINE_IN_RE = /line[\s-]?in|entrada de linha/i;
let lastSignalAt = 0;
let noSignalWarned = false;
let activeInputLabel = '';

async function refreshDevices() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs = devices.filter((d) => d.kind === 'audioinput');
    const outputs = devices.filter((d) => d.kind === 'audiooutput');
    fillSelect(refs.input, inputs, 'Entrada padrão');
    fillSelect(refs.output, outputs, 'Saída padrão');

    if (running) {
      setInputHelp(`Capturando de <strong>${escapeHtml(activeInputLabel || 'entrada selecionada')}</strong>.`, false);
      return;
    }

    const labeled = inputs.some((device) => device.label);
    if (!labeled) {
      setInputHelp('Os nomes das entradas estão ocultos. Clique em <strong>Permitir microfone</strong> para liberar.', true);
      return;
    }

    const lineIn = inputs.find((device) => LINE_IN_RE.test(device.label));
    if (!refs.input.value && lineIn) {
      refs.input.value = lineIn.deviceId;
    }

    const selected = inputs.find((device) => device.deviceId === refs.input.value);
    if (selected) {
      setInputHelp(`Entrada selecionada: <strong>${escapeHtml(selected.label)}</strong>. Clique em <strong>Iniciar</strong>.`, false);
    } else {
      setInputHelp('Escolha o <strong>Line In</strong> na lista e clique em <strong>Iniciar</strong>.', true);
    }
  } catch {
    toast('Não consegui listar os dispositivos de áudio.', 'error');
  }
}

async function grantMic() {
  if (!navigator.mediaDevices?.getUserMedia) {
    toast('Este navegador não suporta captura de áudio. Use Chrome ou Edge.', 'error');
    return;
  }

  const original = refs.grant.textContent;
  refs.grant.disabled = true;
  refs.grant.textContent = 'Liberando...';

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    refs.grant.disabled = false;
    refs.grant.textContent = original;
    setInputHelp('O navegador não respondeu ao pedido de permissão. Clique no <strong>cadeado</strong> ao lado do endereço → Microfone → Permitir, e recarregue a página.', true);
    toast('O pedido de permissão não respondeu.', 'error');
  }, 8000);

  try {
    const temp = await navigator.mediaDevices.getUserMedia({ audio: true });
    clearTimeout(timer);
    if (timedOut) {
      temp.getTracks().forEach((track) => track.stop());
      return;
    }
    temp.getTracks().forEach((track) => track.stop());
    await refreshDevices();
    toast('Microfone liberado. Escolha o Line In na lista.', 'success');
  } catch (err) {
    clearTimeout(timer);
    if (!timedOut) handleMicError(err);
  } finally {
    clearTimeout(timer);
    refs.grant.disabled = false;
    refs.grant.textContent = original;
  }
}

function handleMicError(err) {
  const name = err?.name || '';

  if (name === 'NotAllowedError' || name === 'SecurityError') {
    setInputHelp('Permissão negada. Clique no <strong>cadeado</strong> ao lado do endereço → Microfone → Permitir, e recarregue a página.', true);
    toast('Permissão de microfone negada.', 'error');
  } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    setInputHelp('Nenhuma entrada de áudio encontrada. Verifique o cabo e o driver do line-in.', true);
    toast('Nenhuma entrada de áudio encontrada.', 'error');
  } else if (name === 'NotReadableError' || name === 'TrackStartError') {
    setInputHelp('A entrada está em uso por outro programa. Feche-o e tente de novo.', true);
    toast('A entrada de áudio está em uso.', 'error');
  } else {
    setInputHelp('Não consegui abrir a entrada. Confira a permissão e o driver.', true);
    toast('Não consegui abrir a entrada de áudio.', 'error');
  }
}

function setInputHelp(html, warning) {
  if (!refs.inputHelp) return;
  refs.inputHelp.innerHTML = html;
  refs.inputHelp.classList.toggle('is-warning', Boolean(warning));
}

function fillSelect(select, devices, defaultLabel) {
  const current = select.value;
  select.innerHTML = `<option value="">${defaultLabel}</option>`;

  devices.forEach((device, index) => {
    const option = document.createElement('option');
    option.value = device.deviceId;
    option.textContent = device.label || `Dispositivo ${index + 1}`;
    select.appendChild(option);
  });

  if (current && [...select.options].some((o) => o.value === current)) {
    select.value = current;
  }
}

async function startAudio() {
  if (running) return;

  const deviceId = refs.input.value;
  refs.start.disabled = true;
  refs.start.textContent = 'Conectando...';

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
      video: false,
    });

    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    await ctx.resume();

    source = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 8192;
    analyser.smoothingTimeConstant = 0.72;
    analyser.minDecibels = -100;
    analyser.maxDecibels = -10;
    source.connect(analyser);

    freqData = new Uint8Array(analyser.frequencyBinCount);
    timeData = new Float32Array(analyser.fftSize);
    rmsHistory = [];
    running = true;

    const track = stream.getAudioTracks()[0];
    const label = track?.label || 'entrada padrão';
    activeInputLabel = label;
    lastSignalAt = performance.now();
    noSignalWarned = false;

    refs.start.disabled = true;
    refs.start.textContent = 'Iniciar';
    refs.stop.disabled = false;
    refs.snapshot.disabled = false;
    refs.record.disabled = false;
    refs.hint.classList.add('is-hidden');
    setAudioStatus('on', `Line-in: ${label}`);
    setInputHelp(`Capturando de <strong>${escapeHtml(label)}</strong>. Toque guitarra para ver sinal.`, false);

    refreshDevices();
    loop();
  } catch (err) {
    console.error(err);
    refs.start.disabled = false;
    refs.start.textContent = 'Iniciar';
    handleMicError(err);
    setAudioStatus('error', 'Line-in: erro');
  }
}

function stopAudio() {
  running = false;
  cancelAnimationFrame(raf);

  if (stream) stream.getTracks().forEach((track) => track.stop());
  if (ctx) ctx.close().catch(() => {});
  if (recorder && recorder.state !== 'inactive') {
    // parar a captura não deve baixar uma gravação parcial
    recorder.onstop = null;
    try { recorder.stop(); } catch { /* noop */ }
  }

  stream = null;
  ctx = null;
  source = null;
  analyser = null;
  recorder = null;
  activeInputLabel = '';
  noSignalWarned = false;
  clearTimeout(recTimer);

  refs.start.disabled = false;
  refs.start.textContent = 'Iniciar';
  refs.stop.disabled = true;
  refs.snapshot.disabled = true;
  refs.record.disabled = true;
  refs.record.textContent = 'Gravar 5 s';
  refs.hint.classList.remove('is-hidden');
  setAudioStatus('idle', 'Line-in: parado');
  setInputHelp('Escolha o <strong>Line In</strong> e clique em <strong>Iniciar</strong>.', false);
  drawIdle();
}

function loop() {
  if (!running || !analyser) return;

  analyser.getByteFrequencyData(freqData);
  analyser.getFloatTimeDomainData(timeData);

  const metrics = computeMetrics();
  drawSpectrum();

  const now = performance.now();
  if (now - lastUi > 100) {
    updateMetricsUi(metrics);
    lastUi = now;
  }

  if (metrics.rmsDb > -55 || metrics.peakDb > -40) {
    lastSignalAt = now;
    if (noSignalWarned) {
      noSignalWarned = false;
      setInputHelp(`Capturando de <strong>${escapeHtml(activeInputLabel)}</strong>. Sinal detectado.`, false);
    }
  } else if (!noSignalWarned && now - lastSignalAt > 3000) {
    noSignalWarned = true;
    setInputHelp('Sem sinal. Verifique o cabo, o volume do pedal e se o <strong>Line In</strong> está selecionado.', true);
  }

  if (snapshotFrames) snapshotFrames.push(metrics);

  raf = requestAnimationFrame(loop);
}

function computeMetrics() {
  const n = timeData.length;
  let sum = 0;
  let peak = 0;
  let clipped = 0;

  for (let i = 0; i < n; i += 1) {
    const sample = timeData[i];
    sum += sample * sample;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
    if (abs >= 0.99) clipped += 1;
  }

  const rms = Math.sqrt(sum / n);
  const rmsDb = 20 * Math.log10(Math.max(rms, 1e-7));
  const peakDb = 20 * Math.log10(Math.max(peak, 1e-7));
  const clipPct = (clipped / n) * 100;
  const crest = peakDb - rmsDb;
  const centroid = spectralCentroid();
  const bandsAbs = bandLevels();

  rmsHistory.push(rmsDb);
  if (rmsHistory.length > 240) rmsHistory.shift();

  const noiseDb = noiseFloor();

  return { rmsDb, peakDb, clipPct, crest, centroid, noiseDb, bandsAbs };
}

function bandLevels() {
  const binHz = ctx.sampleRate / analyser.fftSize;
  const minDb = analyser.minDecibels;
  const maxDb = analyser.maxDecibels;

  return BANDS.map(({ range }) => {
    const start = Math.max(1, Math.floor(range[0] / binHz));
    const end = Math.min(freqData.length - 1, Math.ceil(range[1] / binHz));
    let power = 0;
    let count = 0;

    for (let i = start; i <= end; i += 1) {
      const db = minDb + (freqData[i] / 255) * (maxDb - minDb);
      power += 10 ** (db / 10);
      count += 1;
    }

    return 10 * Math.log10(power / Math.max(count, 1) + 1e-12);
  });
}

function spectralCentroid() {
  const binHz = ctx.sampleRate / analyser.fftSize;
  let num = 0;
  let den = 0;

  for (let i = 1; i < freqData.length; i += 1) {
    const weight = freqData[i];
    num += i * binHz * weight;
    den += weight;
  }

  return den > 0 ? num / den : 0;
}

function noiseFloor() {
  if (rmsHistory.length < 24) return -100;
  const sorted = [...rmsHistory].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * 0.1)];
}

function updateMetricsUi(m) {
  setMetric('mRms', `${m.rmsDb.toFixed(1)} dBFS`, m.rmsDb < -48 ? 'is-warn' : '');
  setMetric('mPeak', `${m.peakDb.toFixed(1)} dBFS`, m.peakDb > -1 ? 'is-bad' : '');
  setMetric('mClip', `${m.clipPct.toFixed(2)} %`, m.clipPct > 0.5 ? 'is-bad' : m.clipPct > 0.05 ? 'is-warn' : '');
  setMetric('mCentroid', `${Math.round(m.centroid)} Hz`, '');
  setMetric('mNoise', `${m.noiseDb.toFixed(1)} dBFS`, m.noiseDb > -50 ? 'is-warn' : '');
  setMetric('mCrest', `${m.crest.toFixed(1)} dB`, m.crest < 6 ? 'is-warn' : '');
}

function setMetric(id, text, className) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.className = className || '';
}

function snapshotNow() {
  if (!running) return;

  refs.snapshot.disabled = true;
  refs.snapshot.textContent = 'Analisando...';
  snapshotFrames = [];
  clearTimeout(snapshotTimer);

  snapshotTimer = setTimeout(() => {
    const frames = snapshotFrames || [];
    snapshotFrames = null;
    refs.snapshot.disabled = false;
    refs.snapshot.textContent = 'Analisar agora';

    if (!frames.length) {
      toast('Não coletei quadros suficientes. Tente de novo.', 'error');
      return;
    }

    renderAdvice(aggregate(frames));
  }, 1200);
}

function aggregate(frames) {
  const n = frames.length;
  const sum = (key) => frames.reduce((acc, f) => acc + f[key], 0) / n;
  const bandsAbs = BANDS.map((_, index) => (
    frames.reduce((acc, f) => acc + f.bandsAbs[index], 0) / n
  ));
  const max = Math.max(...bandsAbs);

  return {
    rmsDb: sum('rmsDb'),
    peakDb: sum('peakDb'),
    clipPct: sum('clipPct'),
    crest: sum('crest'),
    centroid: sum('centroid'),
    noiseDb: sum('noiseDb'),
    bandsAbs,
    bandsRel: bandsAbs.map((v) => v - max),
  };
}

function renderAdvice(m) {
  const style = refs.target.value;
  const rawTarget = TARGETS[style] || TARGETS.rock;
  const targetMax = Math.max(...Object.values(rawTarget));
  const target = Object.fromEntries(
    Object.entries(rawTarget).map(([key, value]) => [key, value - targetMax]),
  );

  const actual = Object.fromEntries(
    BANDS.map((band, index) => [band.key, m.bandsRel[index]]),
  );

  const items = [];

  BANDS.forEach((band) => {
    const dev = actual[band.key] - target[band.key];
    if (Math.abs(dev) < 3) return;

    const dir = dev > 0 ? 'hi' : 'lo';
    const title = dev > 0 ? `${band.label} alto (+${dev.toFixed(1)} dB)` : `${band.label} baixo (${dev.toFixed(1)} dB)`;
    items.push({
      severity: dev > 0 ? 'warn' : 'info',
      title,
      text: BAND_TEXT[band.key][dir],
    });
  });

  if (m.clipPct > 0.5) {
    items.push({
      severity: 'bad',
      title: 'Sinal clipando',
      text: 'Reduza AMP Level, DS Volume ou o volume de saída do pedal. Deixe o pico abaixo de −1 dBFS.',
    });
  }

  if (m.rmsDb < -48) {
    items.push({
      severity: 'warn',
      title: 'Sinal muito baixo',
      text: 'Aumente o volume do pedal/interface. Se estiver no line-in, confira o nível de entrada do Windows.',
    });
  }

  if (m.crest < 6) {
    items.push({
      severity: 'warn',
      title: 'Som muito comprimido',
      text: 'Reduza o Sustain do Compressor ou o Gain do DS. Se o ataque sumiu, abaixe também o Level do AMP.',
    });
  }

  if (m.noiseDb > -55 && m.rmsDb < -35) {
    items.push({
      severity: 'warn',
      title: 'Ruído alto',
      text: 'Aumente o Threshold do Noise Gate e reduza Gain/Drive. Cabos e fonte também influenciam.',
    });
  }

  if (m.centroid > 4000) {
    items.push({
      severity: 'info',
      title: 'Som muito brilhante',
      text: 'Se estiver harsh, corte 3.2K no EQ ou abaixe o High do AMP.',
    });
  } else if (m.centroid < 450) {
    items.push({
      severity: 'info',
      title: 'Som escuro',
      text: 'Se estiver abafado, abra o High do AMP ou o 3.2K do EQ.',
    });
  }

  const styleLabel = refs.target.options[refs.target.selectedIndex]?.textContent || style;

  const bars = BANDS.map((band, index) => {
    const level = clamp((m.bandsRel[index] + 30) / 30, 0, 1);
    const width = (level * 100).toFixed(1);
    const value = m.bandsRel[index].toFixed(1);
    const hot = level > 0.82 ? ' is-hot' : '';
    return `<div class="band-row">
      <span>${band.label}</span>
      <div class="band-track"><div class="band-fill${hot}" style="width:${width}%"></div></div>
      <span class="band-value">${value}</span>
    </div>`;
  }).join('');

  const list = items.length
    ? items.map((item) => (
      `<div class="advice-item ${item.severity}">
        <strong>${item.title}</strong>
        <p>${item.text}</p>
      </div>`
    )).join('')
    : `<div class="advice-item good">
        <strong>Balanço equilibrado</strong>
        <p>O espectro está próximo do alvo ${styleLabel}. Ajuste fino a gosto e confira de novo.</p>
      </div>`;

  refs.advice.innerHTML = `
    <div class="advice-item info">
      <strong>Alvo: ${styleLabel} · RMS ${m.rmsDb.toFixed(1)} dBFS</strong>
      <p>Balanço relativo das bandas (0 dB = banda mais forte).</p>
    </div>
    <div class="band-bars">${bars}</div>
    ${list}`;
}

function recordFiveSeconds() {
  if (!running || !stream) return;

  if (!window.MediaRecorder) {
    toast('Seu navegador não suporta gravação.', 'error');
    return;
  }

  try {
    recChunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) recChunks.push(event.data);
    };
    recorder.onstop = () => {
      const type = recorder?.mimeType || 'audio/webm';
      const blob = new Blob(recChunks, { type });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ge100-capture.webm';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      refs.record.textContent = 'Gravar 5 s';
      toast('Gravação baixada.', 'success');
    };

    recorder.start();
    refs.record.textContent = 'Gravando...';
    clearTimeout(recTimer);
    recTimer = setTimeout(() => {
      if (recorder && recorder.state === 'recording') recorder.stop();
    }, 5000);
  } catch (err) {
    console.error(err);
    toast('Falha ao gravar o áudio.', 'error');
    refs.record.textContent = 'Gravar 5 s';
  }
}

async function playTest(kind) {
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!testCtx || testCtx.state === 'closed') testCtx = new AudioCtor();
    await testCtx.resume();

    if (refs.output.value && typeof testCtx.setSinkId === 'function') {
      try { await testCtx.setSinkId(refs.output.value); } catch { /* usa a saída padrão */ }
    }

    const volume = (Number(refs.volume.value) / 100) * 0.25;
    const gain = testCtx.createGain();
    gain.gain.setValueAtTime(0, testCtx.currentTime);
    gain.gain.linearRampToValueAtTime(volume, testCtx.currentTime + 0.02);
    gain.connect(testCtx.destination);

    if (kind === 'sine') {
      const osc = testCtx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 1000;
      osc.connect(gain);
      osc.start();
      scheduleStop(3, gain, osc, volume);
      toast('1 kHz por 3 s. Ligue a saída verde no INPUT do pedal, volume baixo.');
      return;
    }

    if (kind === 'white') {
      const seconds = 3;
      const buffer = testCtx.createBuffer(1, testCtx.sampleRate * seconds, testCtx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;

      const src = testCtx.createBufferSource();
      src.buffer = buffer;
      src.connect(gain);
      src.start();
      scheduleStop(seconds, gain, src, volume);
      toast('Ruído branco por 3 s. Útil para ver a resposta de frequência.');
      return;
    }

    if (kind === 'sweep') {
      const seconds = 5;
      const f0 = 20;
      const f1 = 20000;
      const buffer = testCtx.createBuffer(1, testCtx.sampleRate * seconds, testCtx.sampleRate);
      const data = buffer.getChannelData(0);
      let phase = 0;

      for (let i = 0; i < data.length; i += 1) {
        const t = i / testCtx.sampleRate;
        const freq = f0 * (f1 / f0) ** (t / seconds);
        phase += (2 * Math.PI * freq) / testCtx.sampleRate;
        data[i] = Math.sin(phase) * 0.7;
      }

      const src = testCtx.createBufferSource();
      src.buffer = buffer;
      src.connect(gain);
      src.start();
      scheduleStop(seconds, gain, src, volume);
      toast('Sweep de 20 Hz a 20 kHz por 5 s.');
    }
  } catch (err) {
    console.error(err);
    toast('Falha ao gerar o sinal de teste.', 'error');
  }
}

function scheduleStop(seconds, gain, node, volume) {
  const end = testCtx.currentTime + seconds;
  gain.gain.setValueAtTime(volume, Math.max(testCtx.currentTime, end - 0.04));
  gain.gain.linearRampToValueAtTime(0, end);
  node.stop(end + 0.02);
  node.onended = () => {
    try { gain.disconnect(); } catch { /* noop */ }
  };
}

function setAudioStatus(state, text) {
  if (!refs.audioStatus) return;
  refs.audioStatus.textContent = text;
  refs.audioStatus.className = 'badge' + (state === 'on' ? ' is-on' : state === 'error' ? ' is-error' : '');
}

function xOf(freq) {
  const fMin = 20;
  const fMax = 20000;
  return ((Math.log10(freq) - Math.log10(fMin)) / (Math.log10(fMax) - Math.log10(fMin))) * (W - 90) + 45;
}

function yOf(db) {
  return H - 34 - clamp((db + 100) / 100, 0, 1) * (H - 60);
}

function drawGrid(g) {
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0a0c12');
  bg.addColorStop(1, '#07080b');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  g.font = '11px "Segoe UI", system-ui, sans-serif';
  g.textBaseline = 'middle';

  [100, 1000, 10000].forEach((freq) => {
    const x = xOf(freq);
    g.strokeStyle = 'rgba(255,255,255,.06)';
    g.beginPath();
    g.moveTo(x, 20);
    g.lineTo(x, H - 34);
    g.stroke();
    g.fillStyle = 'rgba(154,162,182,.7)';
    g.textAlign = 'center';
    g.fillText(freq >= 1000 ? `${freq / 1000} kHz` : `${freq} Hz`, x, H - 18);
  });

  [-20, -40, -60, -80].forEach((db) => {
    const y = yOf(db);
    g.strokeStyle = 'rgba(255,255,255,.05)';
    g.beginPath();
    g.moveTo(45, y);
    g.lineTo(W - 45, y);
    g.stroke();
    g.fillStyle = 'rgba(154,162,182,.55)';
    g.textAlign = 'left';
    g.fillText(`${db} dB`, 8, y);
  });

  BANDS.forEach((band, index) => {
    if (index % 2 !== 0) return;
    const x1 = xOf(band.range[0]);
    const x2 = xOf(band.range[1]);
    g.fillStyle = 'rgba(76,201,240,.025)';
    g.fillRect(x1, 20, x2 - x1, H - 54);
  });

  g.strokeStyle = 'rgba(255,255,255,.08)';
  g.beginPath();
  g.moveTo(45, 20);
  g.lineTo(45, H - 34);
  g.lineTo(W - 45, H - 34);
  g.stroke();
}

function drawIdle() {
  const canvas = refs.canvas;
  if (!canvas) return;
  const g = canvas.getContext('2d');
  drawGrid(g);

  g.strokeStyle = 'rgba(76,201,240,.35)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(45, yOf(-100));
  g.lineTo(W - 45, yOf(-100));
  g.stroke();

  g.fillStyle = 'rgba(154,162,182,.55)';
  g.font = '12px "Segoe UI", system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('Aguardando captura do line-in', W / 2, H / 2);
}

function drawSpectrum() {
  const canvas = refs.canvas;
  if (!canvas || !freqData || !analyser) return;
  const g = canvas.getContext('2d');
  drawGrid(g);

  const binHz = ctx.sampleRate / analyser.fftSize;
  const minDb = analyser.minDecibels;
  const maxDb = analyser.maxDecibels;
  const points = [];
  const steps = 720;

  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    const freq = 10 ** (Math.log10(20) + t * (Math.log10(20000) - Math.log10(20)));
    const bin = Math.min(freqData.length - 1, Math.round(freq / binHz));
    const db = minDb + (freqData[bin] / 255) * (maxDb - minDb);
    points.push([xOf(freq), yOf(db)]);
  }

  const fill = g.createLinearGradient(0, 20, 0, H - 34);
  fill.addColorStop(0, 'rgba(76,201,240,.28)');
  fill.addColorStop(1, 'rgba(76,201,240,0)');

  g.beginPath();
  g.moveTo(points[0][0], H - 34);
  points.forEach(([x, y]) => g.lineTo(x, y));
  g.lineTo(points[points.length - 1][0], H - 34);
  g.closePath();
  g.fillStyle = fill;
  g.fill();

  g.beginPath();
  points.forEach(([x, y], index) => {
    if (index === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  });

  const stroke = g.createLinearGradient(45, 0, W - 45, 0);
  stroke.addColorStop(0, 'rgba(76,201,240,.9)');
  stroke.addColorStop(0.6, 'rgba(255,196,92,.95)');
  stroke.addColorStop(1, 'rgba(255,159,28,.9)');
  g.strokeStyle = stroke;
  g.lineWidth = 2;
  g.stroke();
}
