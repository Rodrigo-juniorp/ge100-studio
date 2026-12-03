// Análise de áudio local (arquivo ou captura da aba) sem enviar nada para a internet.
// Mede o espectro em 6 bandas, centroide espectral e dinâmica (crest factor).

import { clamp } from './ui.js';
import { EQ_DB_RANGE } from './catalog.js';

export const ANALYSIS_BANDS = [
  { key: 'low', label: 'Grave', range: [60, 160] },
  { key: 'lowmid', label: 'Médio-baixo', range: [160, 400] },
  { key: 'mid', label: 'Médio', range: [400, 1000] },
  { key: 'highmid', label: 'Médio-alto', range: [1000, 3000] },
  { key: 'presence', label: 'Presença', range: [3000, 6000] },
  { key: 'high', label: 'Agudos', range: [6000, 12000] },
];

const FFT_SIZE = 4096;
const MAX_FRAMES = 700;

let hannWindow = null;

function getHann(n) {
  if (hannWindow && hannWindow.length === n) return hannWindow;
  const win = new Float32Array(n);
  for (let i = 0; i < n; i += 1) win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
  hannWindow = win;
  return win;
}

// FFT radix-2 in-place (Cooley-Tukey).
function fft(re, im) {
  const n = re.length;

  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
      tmp = im[i]; im[i] = im[j]; im[j] = tmp;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let curR = 1;
      let curI = 0;
      const half = len >> 1;
      for (let k = 0; k < half; k += 1) {
        const a = i + k;
        const b = a + half;
        const vr = re[b] * curR - im[b] * curI;
        const vi = re[b] * curI + im[b] * curR;
        re[b] = re[a] - vr;
        im[b] = im[a] - vi;
        re[a] += vr;
        im[a] += vi;
        const nextR = curR * wr - curI * wi;
        curI = curR * wi + curI * wr;
        curR = nextR;
      }
    }
  }
}

export async function decodeAudioBlob(blob) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) throw new Error('Seu navegador não suporta Web Audio.');

  let ctx;
  try {
    ctx = new Ctx();
    const data = await blob.arrayBuffer();
    return await ctx.decodeAudioData(data);
  } catch {
    throw new Error('Não consegui ler o áudio desse arquivo. Use MP3, WAV, OGG, M4A ou um vídeo MP4.');
  } finally {
    if (ctx) ctx.close().catch(() => {});
  }
}

export function analyzeAudioBuffer(buffer) {
  const chCount = buffer.numberOfChannels;
  const sr = buffer.sampleRate;
  const length = buffer.length;
  if (!chCount || !length || !sr) throw new Error('Áudio vazio ou inválido.');

  const channels = [];
  for (let c = 0; c < chCount; c += 1) channels.push(buffer.getChannelData(c));

  const hop = FFT_SIZE / 2;
  const frameCount = Math.max(1, Math.floor((length - FFT_SIZE) / hop) + 1);
  const frameRms = new Float32Array(frameCount);

  let totalSq = 0;
  let counted = 0;
  let peak = 0;

  for (let f = 0; f < frameCount; f += 1) {
    const offset = f * hop;
    const end = Math.min(offset + FFT_SIZE, length);
    let sq = 0;
    let framePeak = 0;
    for (let i = offset; i < end; i += 1) {
      let sample = 0;
      for (let c = 0; c < chCount; c += 1) sample += channels[c][i];
      sample /= chCount;
      sq += sample * sample;
      const abs = Math.abs(sample);
      if (abs > framePeak) framePeak = abs;
    }
    const n = Math.max(1, end - offset);
    frameRms[f] = Math.sqrt(sq / n);
    totalSq += sq;
    counted += n;
    if (framePeak > peak) peak = framePeak;
  }

  const rms = Math.sqrt(totalSq / Math.max(1, counted));
  const rmsDb = 20 * Math.log10(Math.max(rms, 1e-8));
  const peakDb = 20 * Math.log10(Math.max(peak, 1e-8));

  if (rmsDb < -58) {
    throw new Error('O áudio está praticamente em silêncio. Aumente o volume e tente de novo.');
  }

  let maxRms = 0;
  for (let f = 0; f < frameCount; f += 1) if (frameRms[f] > maxRms) maxRms = frameRms[f];

  // Ignora silêncios e trechos muito baixos para o espectro refletir o som tocado.
  const threshold = Math.max(maxRms * 0.08, 10 ** (-60 / 20));
  const usable = [];
  for (let f = 0; f < frameCount; f += 1) {
    if (frameRms[f] >= threshold) usable.push(f);
  }
  if (!usable.length) throw new Error('Não encontrei som suficiente para analisar.');

  const step = Math.max(1, Math.ceil(usable.length / MAX_FRAMES));
  const bins = FFT_SIZE / 2;
  const sumPower = new Float64Array(bins);
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  const win = getHann(FFT_SIZE);
  let framesUsed = 0;

  for (let i = 0; i < usable.length; i += step) {
    const offset = usable[i] * hop;
    const available = Math.max(0, Math.min(FFT_SIZE, length - offset));
    for (let j = 0; j < FFT_SIZE; j += 1) {
      let sample = 0;
      if (j < available) {
        for (let c = 0; c < chCount; c += 1) sample += channels[c][offset + j];
        sample /= chCount;
      }
      re[j] = sample * win[j];
      im[j] = 0;
    }

    fft(re, im);

    for (let k = 1; k < bins; k += 1) {
      sumPower[k] += re[k] * re[k] + im[k] * im[k];
    }
    framesUsed += 1;
  }

  const binHz = sr / FFT_SIZE;
  const bandsDb = ANALYSIS_BANDS.map(({ range }) => {
    const start = Math.max(1, Math.round(range[0] / binHz));
    const end = Math.min(bins - 1, Math.round(range[1] / binHz));
    let power = 0;
    let count = 0;
    for (let k = start; k <= end; k += 1) {
      power += sumPower[k];
      count += 1;
    }
    const mean = power / Math.max(count, 1) / Math.max(framesUsed, 1);
    return 10 * Math.log10(mean + 1e-20);
  });

  const maxBand = Math.max(...bandsDb);
  const bandsRel = bandsDb.map((db) => db - maxBand);

  let weighted = 0;
  let weight = 0;
  for (let k = 1; k < bins; k += 1) {
    weighted += k * binHz * sumPower[k];
    weight += sumPower[k];
  }
  const centroid = weight > 0 ? weighted / weight : 0;

  const duration = length / sr;

  return {
    duration,
    sampleRate: sr,
    framesUsed,
    rmsDb,
    peakDb,
    crest: Math.max(0, peakDb - rmsDb),
    centroid,
    bandsDb,
    bandsRel,
    bands: Object.fromEntries(ANALYSIS_BANDS.map((b, i) => [b.key, bandsDb[i]])),
  };
}

export async function analyzeAudioBlob(blob) {
  return analyzeAudioBuffer(await decodeAudioBlob(blob));
}

export function describeAnalysis(a) {
  if (!a) return '';
  const rel = a.bandsRel;
  const index = Object.fromEntries(ANALYSIS_BANDS.map((band, i) => [band.key, rel[i]]));
  const mid = index.mid || 0;
  const lowDiff = index.low - mid;
  const airDiff = (index.presence + index.high) / 2 - mid;

  const tone = [];
  if (lowDiff > 4) tone.push('graves fortes');
  else if (lowDiff < -4) tone.push('graves contidos');
  if (airDiff > 3) tone.push('agudos brilhantes');
  else if (airDiff < -5) tone.push('agudos suaves');

  const dynamics = a.crest < 9
    ? `crest ${a.crest.toFixed(1)} dB (comprimido/distorcido)`
    : a.crest > 16
      ? `crest ${a.crest.toFixed(1)} dB (dinâmico/limpo)`
      : `crest ${a.crest.toFixed(1)} dB`;

  const duration = a.duration >= 60
    ? `${(a.duration / 60).toFixed(1)} min`
    : `${a.duration.toFixed(1)} s`;

  return `Áudio analisado (${duration}): ${tone.join(', ') || 'timbre equilibrado'}; `
    + `centroide ${Math.round(a.centroid)} Hz; ${dynamics}.`;
}

// Usa as medidas reais do áudio para corrigir graves, agudos, ganho e gate.
export function applyAudioAnalysis(preset, a) {
  if (!preset?.modules || !a) return preset;

  const rel = a.bandsRel;
  const index = Object.fromEntries(ANALYSIS_BANDS.map((band, i) => [band.key, rel[i]]));
  const mid = index.mid || 0;
  const clampDiff = (value, limit = 15) => clamp(value, -limit, limit);
  const lowDiff = clampDiff(index.low - mid);
  const presenceDiff = clampDiff(index.presence - mid);
  const airDiff = clampDiff((index.presence + index.high) / 2 - mid);

  const amp = preset.modules.amp.params;
  const eq = preset.modules.eq.params;

  preset.modules.eq.enabled = true;
  amp.Low = clamp(Math.round(50 + lowDiff * 2.1), 0, 100);
  amp.High = clamp(Math.round(52 + airDiff * 1.9), 0, 100);
  // EQ no pedal é em dB (-12..+12), com 0 = plano.
  eq['160'] = clamp(Math.round(lowDiff * 0.58), -EQ_DB_RANGE, EQ_DB_RANGE);
  eq['800'] = clamp(Math.round(-lowDiff * 0.15), -EQ_DB_RANGE, EQ_DB_RANGE);
  eq['3.2K'] = clamp(Math.round(presenceDiff * 0.55), -EQ_DB_RANGE, EQ_DB_RANGE);

  if (a.centroid > 2200) {
    eq['3.2K'] = clamp(eq['3.2K'] + 1, -EQ_DB_RANGE, EQ_DB_RANGE);
    amp.High = clamp(amp.High + 5, 0, 100);
  } else if (a.centroid < 800) {
    eq['3.2K'] = clamp(eq['3.2K'] - 1, -EQ_DB_RANGE, EQ_DB_RANGE);
    amp.High = clamp(amp.High - 5, 0, 100);
  }

  const ds = preset.modules.ds;
  const ns = preset.modules.ns;

  if (a.crest < 9) {
    if (!ds.enabled) {
      ds.enabled = true;
      ds.type = 'Tube Drive';
      ds.params = { Volume: 66, Gain: 35, Tone: 55 };
    }
    if ('Gain' in ds.params) {
      ds.params.Gain = clamp(Math.round(ds.params.Gain + (9 - a.crest) * 4), 0, 100);
    }
    amp.Gain = clamp(Math.round(amp.Gain + (9 - a.crest) * 2), 0, 100);
    ns.enabled = true;
    ns.params.Threshold = clamp(Math.round(36 + (9 - a.crest) * 2.5), 0, 85);
  } else if (a.crest > 16) {
    if (ds.enabled && 'Gain' in ds.params) {
      ds.params.Gain = clamp(Math.round(ds.params.Gain - 8), 0, 100);
    }
    amp.Gain = clamp(Math.round(amp.Gain - 6), 0, 100);
  }

  return preset;
}

// Captura o áudio de uma aba/janela compartilhada (Chrome/Edge: marque "compartilhar áudio").
export async function captureTabAudio(seconds = 8, onStatus = () => {}) {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    throw new Error('Captura de aba não é suportada neste navegador. Use Chrome ou Edge.');
  }

  onStatus('Escolha a aba e marque “compartilhar áudio da aba”...');

  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
    });
  } catch (err) {
    if (err?.name === 'NotAllowedError') throw new Error('Captura cancelada.');
    throw new Error(`Não foi possível capturar a aba: ${err?.message || err}`);
  }

  const audioTracks = stream.getAudioTracks();
  if (!audioTracks.length) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error('Nenhum áudio foi compartilhado. Marque a opção de compartilhar o áudio da aba.');
  }

  const audioStream = new MediaStream(audioTracks);
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
    .find((type) => window.MediaRecorder?.isTypeSupported?.(type)) || '';

  let recorder;
  try {
    recorder = new MediaRecorder(audioStream, mime ? { mimeType: mime } : undefined);
  } catch {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error('Não consegui iniciar a gravação do áudio.');
  }

  try {
    const blob = await new Promise((resolve, reject) => {
      const chunks = [];
      let ticker = 0;

      recorder.ondataavailable = (event) => {
        if (event.data?.size) chunks.push(event.data);
      };
      recorder.onerror = () => {
        clearInterval(ticker);
        reject(new Error('Falha ao gravar o áudio da aba.'));
      };
      recorder.onstop = () => {
        clearInterval(ticker);
        resolve(new Blob(chunks, { type: recorder.mimeType || mime || 'audio/webm' }));
      };

      recorder.start(200);

      let remaining = Math.max(1, Math.round(seconds));
      onStatus(`Gravando... ${remaining}s`);
      ticker = setInterval(() => {
        remaining -= 1;
        if (remaining > 0) onStatus(`Gravando... ${remaining}s`);
      }, 1000);

      setTimeout(() => {
        if (recorder.state !== 'inactive') {
          try { recorder.stop(); } catch { /* noop */ }
        }
      }, Math.max(1, seconds) * 1000);
    });

    if (!blob.size) throw new Error('A gravação saiu vazia. Verifique o áudio da aba.');
    return blob;
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

export function analysisToJson(a) {
  const round = (value, digits = 1) => Number(value.toFixed(digits));
  return {
    durationSeconds: round(a.duration, 2),
    sampleRate: a.sampleRate,
    frames: a.framesUsed,
    rmsDb: round(a.rmsDb),
    peakDb: round(a.peakDb),
    crestDb: round(a.crest),
    centroidHz: Math.round(a.centroid),
    bandsDb: Object.fromEntries(ANALYSIS_BANDS.map((band, i) => [band.key, round(a.bandsDb[i])])),
    bandsRelativeDb: Object.fromEntries(ANALYSIS_BANDS.map((band, i) => [band.key, round(a.bandsRel[i])])),
  };
}
