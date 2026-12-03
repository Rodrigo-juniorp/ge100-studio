import { escapeHtml } from './ui.js';

export const MODULE_ORDER = ['fx', 'ds', 'amp', 'ns', 'eq', 'mod', 'dly', 'rev'];

export const MODULES = {
  fx: {
    label: 'FX',
    title: 'Efeitos',
    badge: '',
    hint: 'Compressão, boost, wah e filtros.',
    types: [
      'Compressor', 'Pure Boost', 'E.L. Flanger', 'Tremolo', 'Phaser',
      'Pedal Wah', 'Auto Monkey', 'Touch Wah', 'Slow Engine', 'Drop Bit',
    ],
  },
  ds: {
    label: 'DS',
    title: 'Distorção',
    badge: 'badge-pink',
    hint: 'Overdrive, distorção e fuzz.',
    types: [
      'Flex Boost', 'Preamp OD', 'Tube Drive', 'Juicer Drive', 'Vintage OD',
      'Super Drive', 'Blink Drive', 'Split Drive', 'Modern OD', 'Classic OD',
      'Distortion', 'Fab DS', 'Modern DS', 'Pi Fuzz', 'Face Fuzz',
      'Bend Fuzz', 'Hog Fuzz', 'Modern Fuzz', 'Metal Land', 'Metal Club',
      'Metal Man', 'Acoustic A', 'Acoustic B',
    ],
  },
  amp: {
    label: 'AMP',
    title: 'Simulação de amp',
    badge: 'badge-blue',
    hint: 'F.Clean, British, USA e outros.',
    types: [
      'F.Clean', 'Jazz Clean', 'Bassman', 'British 30',
      'British 800', 'USA Star', 'USA Black',
    ],
  },
  ns: {
    label: 'NS',
    title: 'Noise Gate',
    badge: 'badge-green',
    hint: 'Corta o ruído entre as notas.',
    types: ['Noise Gate'],
  },
  eq: {
    label: 'EQ',
    title: 'Equalizador',
    badge: '',
    hint: '3 bandas em dB: 160 Hz, 800 Hz e 3.2 kHz. 0 = plano.',
    types: ['3-Band EQ'],
  },
  mod: {
    label: 'MOD',
    title: 'Modulação',
    badge: 'badge-blue',
    hint: 'Chorus, flanger, phaser, tremolo...',
    types: [
      'Chorus', 'Flanger', 'T.Flanger', 'Phaser', 'Step Phaser',
      'Tremolo', 'Pitch', 'Vibrato', 'Filter', 'Ring Mod', 'Stutter',
    ],
  },
  dly: {
    label: 'DLY',
    title: 'Delay',
    badge: '',
    hint: 'Digital, analog, tape, reverse...',
    types: ['Digital', 'Analog', 'Dynamic', 'Tape Echo', 'Echo', 'Reverse'],
  },
  rev: {
    label: 'REV',
    title: 'Reverb',
    badge: 'badge-blue',
    hint: 'Room, hall, church, plate, spring...',
    types: ['Room', 'Hall', 'Church', 'Plate', 'Mod', 'Spring', 'Treverb'],
  },
};

// Faixa do EQ no display do GE100: -12 dB a +12 dB, 0 = plano.
export const EQ_DB_RANGE = 12;

const p = (name, def = 50, opts = {}) => ({
  name,
  default: def,
  min: opts.min ?? 0,
  max: opts.max ?? 100,
  step: opts.step ?? 1,
  unit: opts.unit || '',
  signed: Boolean(opts.signed),
});

// O EQ do pedal não usa 0-100: usa dB, com sinal no display.
const eqBand = (name) => p(name, 0, {
  min: -EQ_DB_RANGE,
  max: EQ_DB_RANGE,
  step: 1,
  unit: 'dB',
  signed: true,
});

export function paramsFor(moduleKey, type) {
  switch (moduleKey) {
    case 'amp':
      return [p('Level', 60), p('Gain', 40), p('Low', 50), p('High', 55)];
    case 'ds':
      if (type === 'Acoustic A' || type === 'Acoustic B') {
        return [p('Level', 60), p('Tone', 50)];
      }
      // No pedal: Volume, Tone e Gain (nesta ordem na tela).
      return [p('Volume', 65), p('Tone', 50), p('Gain', 45)];
    case 'ns':
      return [p('Threshold', 35)];
    case 'eq':
      return [eqBand('160'), eqBand('800'), eqBand('3.2K')];
    case 'mod':
      // No pedal: Rate, Depth e Level (Pitch troca Level por Degree).
      if (type === 'Pitch') return [p('Rate', 30), p('Depth', 35), p('Degree', 50)];
      return [p('Rate', 30), p('Depth', 35), p('Level', 35)];
    case 'dly':
      return [p('Time', 35), p('Feedback', 30), p('Level', 30)];
    case 'rev':
      return [p('Decay', 40), p('Level', 30)];
    case 'fx':
      switch (type) {
        case 'Compressor': return [p('Volume', 60), p('Attack', 35), p('Sustain', 50)];
        case 'Pure Boost': return [p('Boost', 50), p('Tone', 50)];
        case 'E.L. Flanger': return [p('Rate', 30), p('Depth', 45), p('Feedback', 35)];
        case 'Tremolo': return [p('Rate', 40), p('Depth', 45)];
        case 'Phaser': return [p('Rate', 30), p('Depth', 45)];
        case 'Pedal Wah': return [];
        case 'Auto Monkey': return [p('Rate', 35), p('Depth', 50)];
        case 'Touch Wah': return [p('Sensitivity', 50), p('Tone', 50)];
        case 'Slow Engine': return [p('Rate', 30), p('Depth', 50)];
        case 'Drop Bit': return [p('Sample Rate', 50), p('Bit Depth', 50)];
        default: return [p('Level', 50)];
      }
    default:
      return [];
  }
}

export function defaultsFor(moduleKey, type) {
  const out = {};
  for (const param of paramsFor(moduleKey, type)) out[param.name] = param.default;
  return out;
}

// Mantém o valor dentro da faixa do parâmetro e no passo certo.
export function clampParamValue(param, value) {
  const n = Number(value);
  if (!param || !Number.isFinite(n)) return param ? param.default : 0;
  const step = param.step || 1;
  const snapped = Math.round((n - param.min) / step) * step + param.min;
  const clamped = Math.max(param.min, Math.min(param.max, snapped));
  return Number(clamped.toFixed(2));
}

// Mostra o valor do jeito que aparece no pedal: EQ em dB com sinal (+03, -02, 0).
export function formatParamValue(param, value, { unit = false } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  if (!param?.signed) return String(n);
  const core = n === 0 ? '0' : `${n > 0 ? '+' : '-'}${String(Math.abs(n)).padStart(2, '0')}`;
  return unit && param.unit ? `${core} ${param.unit}` : core;
}

// Converte um EQ antigo salvo em 0-100 para a escala do pedal (-12..+12 dB).
export function eqLegacyToDb(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const scaled = ((Math.max(0, Math.min(100, n)) - 50) / 50) * EQ_DB_RANGE;
  return Math.round(scaled);
}

export function defaultPreset() {
  const modules = {};
  for (const key of MODULE_ORDER) {
    const type = MODULES[key].types[0];
    modules[key] = {
      enabled: key === 'amp' || key === 'rev',
      type,
      params: defaultsFor(key, type),
    };
  }
  return { name: 'MEU TOM', slot: 'U01', exp: 'VOLUME', version: 2, modules };
}

const m = (type, enabled, params = {}) => ({ type, enabled, params });

export const TEMPLATES = [
  {
    id: 'clean',
    label: 'Clean',
    exp: 'REVERB',
    modules: {
      fx: m('Compressor', true, { Volume: 60, Attack: 30, Sustain: 45 }),
      ds: m('Tube Drive', false, { Volume: 60, Gain: 20, Tone: 50 }),
      amp: m('F.Clean', true, { Level: 60, Gain: 25, Low: 50, High: 60 }),
      ns: m('Noise Gate', false, { Threshold: 30 }),
      eq: m('3-Band EQ', false, { 160: 0, 800: 0, '3.2K': 0 }),
      mod: m('Chorus', true, { Rate: 20, Depth: 25 }),
      dly: m('Analog', false, { Time: 30, Feedback: 25, Level: 20 }),
      rev: m('Spring', true, { Decay: 30, Level: 20 }),
    },
  },
  {
    id: 'blues',
    label: 'Blues',
    exp: 'GAIN',
    modules: {
      fx: m('Compressor', false, { Volume: 55, Attack: 35, Sustain: 40 }),
      ds: m('Tube Drive', true, { Volume: 70, Gain: 20, Tone: 50 }),
      amp: m('British 30', true, { Level: 60, Gain: 50, Low: 45, High: 55 }),
      ns: m('Noise Gate', false, { Threshold: 28 }),
      eq: m('3-Band EQ', false, { 160: 0, 800: 0, '3.2K': 0 }),
      mod: m('Tremolo', false, { Rate: 35, Depth: 40 }),
      dly: m('Analog', false, { Time: 30, Feedback: 25, Level: 18 }),
      rev: m('Room', true, { Decay: 30, Level: 18 }),
    },
  },
  {
    id: 'rock',
    label: 'Rock',
    exp: 'GAIN',
    modules: {
      fx: m('Compressor', false, { Volume: 55, Attack: 30, Sustain: 40 }),
      ds: m('Super Drive', true, { Volume: 65, Gain: 35, Tone: 50 }),
      amp: m('British 800', true, { Level: 60, Gain: 60, Low: 50, High: 60 }),
      ns: m('Noise Gate', true, { Threshold: 30 }),
      eq: m('3-Band EQ', true, { 160: 0, 800: 1, '3.2K': 1 }),
      mod: m('Chorus', false, { Rate: 20, Depth: 30 }),
      dly: m('Analog', true, { Time: 35, Feedback: 30, Level: 22 }),
      rev: m('Room', true, { Decay: 30, Level: 20 }),
    },
  },
  {
    id: 'metal',
    label: 'Metal',
    exp: 'GAIN',
    modules: {
      fx: m('Compressor', true, { Volume: 65, Attack: 25, Sustain: 55 }),
      ds: m('Tube Drive', true, { Volume: 60, Gain: 25, Tone: 55 }),
      amp: m('USA Black', true, { Level: 60, Gain: 70, Low: 55, High: 60 }),
      ns: m('Noise Gate', true, { Threshold: 40 }),
      eq: m('3-Band EQ', true, { 160: 0, 800: 1, '3.2K': 2 }),
      mod: m('Chorus', false, { Rate: 20, Depth: 25 }),
      dly: m('Analog', false, { Time: 30, Feedback: 25, Level: 18 }),
      rev: m('Hall', true, { Decay: 35, Level: 18 }),
    },
  },
  {
    id: 'lead',
    label: 'Lead',
    exp: 'GAIN',
    modules: {
      fx: m('Compressor', false, { Volume: 55, Attack: 30, Sustain: 40 }),
      ds: m('Tube Drive', true, { Volume: 65, Gain: 30, Tone: 55 }),
      amp: m('USA Star', true, { Level: 65, Gain: 65, Low: 50, High: 55 }),
      ns: m('Noise Gate', true, { Threshold: 35 }),
      eq: m('3-Band EQ', false, { 160: 0, 800: 0, '3.2K': 0 }),
      mod: m('Chorus', false, { Rate: 18, Depth: 25 }),
      dly: m('Analog', true, { Time: 40, Feedback: 32, Level: 25 }),
      rev: m('Hall', true, { Decay: 45, Level: 22 }),
    },
  },
  {
    id: 'ambient',
    label: 'Ambient',
    exp: 'REVERB',
    modules: {
      fx: m('Compressor', true, { Volume: 55, Attack: 40, Sustain: 35 }),
      ds: m('Tube Drive', false, { Volume: 60, Gain: 20, Tone: 50 }),
      amp: m('Jazz Clean', true, { Level: 60, Gain: 20, Low: 50, High: 55 }),
      ns: m('Noise Gate', false, { Threshold: 30 }),
      eq: m('3-Band EQ', false, { 160: 0, 800: 0, '3.2K': 0 }),
      mod: m('Chorus', true, { Rate: 15, Depth: 40 }),
      dly: m('Tape Echo', true, { Time: 45, Feedback: 40, Level: 30 }),
      rev: m('Mod', true, { Decay: 60, Level: 30 }),
    },
  },
  {
    id: 'punk',
    label: 'Punk',
    exp: 'GAIN',
    modules: {
      fx: m('Compressor', false, { Volume: 55, Attack: 25, Sustain: 35 }),
      ds: m('Super Drive', true, { Volume: 70, Gain: 45, Tone: 55 }),
      amp: m('British 800', true, { Level: 60, Gain: 65, Low: 45, High: 65 }),
      ns: m('Noise Gate', true, { Threshold: 35 }),
      eq: m('3-Band EQ', true, { 160: -1, 800: 1, '3.2K': 2 }),
      mod: m('Chorus', false, { Rate: 20, Depth: 25 }),
      dly: m('Analog', false, { Time: 25, Feedback: 20, Level: 15 }),
      rev: m('Room', true, { Decay: 20, Level: 15 }),
    },
  },
  {
    id: 'gospel',
    label: 'Gospel',
    exp: 'VOLUME',
    modules: {
      fx: m('Compressor', true, { Volume: 60, Attack: 35, Sustain: 45 }),
      ds: m('Tube Drive', false, { Volume: 60, Gain: 15, Tone: 50 }),
      amp: m('F.Clean', true, { Level: 65, Gain: 30, Low: 50, High: 60 }),
      ns: m('Noise Gate', false, { Threshold: 25 }),
      eq: m('3-Band EQ', true, { 160: 0, 800: 1, '3.2K': 1 }),
      mod: m('Chorus', true, { Rate: 18, Depth: 30 }),
      dly: m('Analog', true, { Time: 35, Feedback: 28, Level: 22 }),
      rev: m('Hall', true, { Decay: 40, Level: 22 }),
    },
  },
  {
    id: 'djent',
    label: 'Djent',
    exp: 'GAIN',
    modules: {
      fx: m('Compressor', false, { Volume: 55, Attack: 20, Sustain: 40 }),
      ds: m('Tube Drive', true, { Volume: 70, Gain: 15, Tone: 55 }),
      amp: m('USA Black', true, { Level: 55, Gain: 75, Low: 40, High: 65 }),
      ns: m('Noise Gate', true, { Threshold: 55 }),
      eq: m('3-Band EQ', true, { 160: -2, 800: -1, '3.2K': 4 }),
      mod: m('Chorus', false, { Rate: 20, Depth: 25 }),
      dly: m('Analog', false, { Time: 30, Feedback: 25, Level: 15 }),
      rev: m('Room', true, { Decay: 15, Level: 10 }),
    },
  },
  {
    id: 'surf',
    label: 'Surf',
    exp: 'REVERB',
    modules: {
      fx: m('Compressor', true, { Volume: 55, Attack: 30, Sustain: 35 }),
      ds: m('Tube Drive', false, { Volume: 60, Gain: 15, Tone: 50 }),
      amp: m('Bassman', true, { Level: 60, Gain: 35, Low: 50, High: 55 }),
      ns: m('Noise Gate', false, { Threshold: 25 }),
      eq: m('3-Band EQ', false, { 160: 0, 800: 0, '3.2K': 0 }),
      mod: m('Tremolo', true, { Rate: 35, Depth: 45 }),
      dly: m('Analog', true, { Time: 30, Feedback: 20, Level: 18 }),
      rev: m('Spring', true, { Decay: 50, Level: 30 }),
    },
  },
  {
    id: 'funk',
    label: 'Funk',
    exp: 'VOLUME',
    modules: {
      fx: m('Compressor', true, { Volume: 60, Attack: 20, Sustain: 55 }),
      ds: m('Tube Drive', false, { Volume: 55, Gain: 10, Tone: 50 }),
      amp: m('F.Clean', true, { Level: 60, Gain: 25, Low: 45, High: 60 }),
      ns: m('Noise Gate', false, { Threshold: 25 }),
      eq: m('3-Band EQ', true, { 160: -1, 800: 2, '3.2K': 1 }),
      mod: m('Chorus', false, { Rate: 20, Depth: 20 }),
      dly: m('Analog', false, { Time: 25, Feedback: 18, Level: 15 }),
      rev: m('Room', true, { Decay: 15, Level: 10 }),
    },
  },
  {
    id: 'country',
    label: 'Country',
    exp: 'VOLUME',
    modules: {
      fx: m('Compressor', true, { Volume: 58, Attack: 30, Sustain: 40 }),
      ds: m('Tube Drive', false, { Volume: 55, Gain: 10, Tone: 50 }),
      amp: m('F.Clean', true, { Level: 60, Gain: 30, Low: 45, High: 60 }),
      ns: m('Noise Gate', false, { Threshold: 25 }),
      eq: m('3-Band EQ', true, { 160: -1, 800: 0, '3.2K': 2 }),
      mod: m('Chorus', false, { Rate: 20, Depth: 20 }),
      dly: m('Analog', true, { Time: 22, Feedback: 18, Level: 22 }),
      rev: m('Spring', true, { Decay: 35, Level: 20 }),
    },
  },
  {
    id: 'acoustic',
    label: 'Acoustic',
    exp: 'VOLUME',
    modules: {
      fx: m('Compressor', true, { Volume: 60, Attack: 40, Sustain: 35 }),
      ds: m('Acoustic A', true, { Level: 60, Tone: 55 }),
      amp: m('F.Clean', false, { Level: 50, Gain: 20, Low: 50, High: 55 }),
      ns: m('Noise Gate', false, { Threshold: 25 }),
      eq: m('3-Band EQ', true, { 160: -1, 800: 1, '3.2K': 2 }),
      mod: m('Chorus', false, { Rate: 15, Depth: 20 }),
      dly: m('Analog', false, { Time: 30, Feedback: 20, Level: 15 }),
      rev: m('Room', true, { Decay: 25, Level: 15 }),
    },
  },
];

export function applyTemplate(template) {
  const preset = defaultPreset();
  preset.name = template.label.toUpperCase().slice(0, 12);
  preset.exp = template.exp;
  for (const key of MODULE_ORDER) {
    const cfg = template.modules[key];
    if (!cfg) continue;
    preset.modules[key] = {
      enabled: Boolean(cfg.enabled),
      type: cfg.type,
      params: { ...defaultsFor(key, cfg.type), ...(cfg.params || {}) },
    };
  }
  return preset;
}

export function normalizePreset(raw, { eqScale = 'auto' } = {}) {
  const base = defaultPreset();
  if (!raw || typeof raw !== 'object') return base;

  const preset = {
    name: typeof raw.name === 'string' ? raw.name.toUpperCase().slice(0, 12) : base.name,
    slot: /^U\d{2}$/.test(raw.slot) ? raw.slot : base.slot,
    exp: typeof raw.exp === 'string' ? raw.exp : base.exp,
    version: 2,
    modules: {},
  };

  // Presets antigos guardavam o EQ em 0-100. Detecta e converte para dB.
  const rawEq = raw.modules?.eq?.params;
  const legacyEq = eqScale === 'legacy'
    || (eqScale === 'auto'
      && raw.version !== 2
      && Object.values(rawEq || {}).some((value) => {
        const n = Number(value);
        return Number.isFinite(n) && (n > EQ_DB_RANGE || n < -EQ_DB_RANGE);
      }));

  for (const key of MODULE_ORDER) {
    const src = raw.modules?.[key];
    const types = MODULES[key].types;
    const type = src && types.includes(src.type) ? src.type : types[0];
    const paramMeta = new Map(paramsFor(key, type).map((param) => [param.name, param]));
    const params = { ...defaultsFor(key, type) };
    if (src?.params && typeof src.params === 'object') {
      for (const [name, value] of Object.entries(src.params)) {
        const param = paramMeta.get(name);
        if (!param) continue;
        let n = Number(value);
        if (!Number.isFinite(n)) continue;
        if (key === 'eq' && legacyEq) n = eqLegacyToDb(n);
        params[name] = clampParamValue(param, n);
      }
    }
    preset.modules[key] = {
      enabled: src ? Boolean(src.enabled) : (key === 'amp' || key === 'rev'),
      type,
      params,
    };
  }
  return preset;
}

export function buildRecipe(preset) {
  const chips = `
    <div class="recipe-meta">
      <span class="chip">${escapeHtml(preset.name || 'SEM NOME')}</span>
      <span class="chip">Slot ${escapeHtml(preset.slot)}</span>
      <span class="chip">EXP: ${escapeHtml(preset.exp)}</span>
    </div>`;

  const chain = MODULE_ORDER.map((key) => {
    const mod = preset.modules[key];
    const meta = MODULES[key];
    const state = mod.enabled
      ? `<strong>${escapeHtml(mod.type)}</strong>`
      : '<span class="muted">desligado</span>';
    return `<li><b>${meta.label}</b> — ${state}</li>`;
  }).join('');

  const params = MODULE_ORDER.map((key) => {
    const mod = preset.modules[key];
    if (!mod.enabled) return '';
    const entries = Object.entries(mod.params || {});
    const meta = new Map(paramsFor(key, mod.type).map((param) => [param.name, param]));
    const list = entries.length
      ? `<div class="param-list">${entries.map(([name, value]) => (
        `<span>${escapeHtml(name)} <b>${escapeHtml(formatParamValue(meta.get(name), value, { unit: true }))}</b></span>`
      )).join('')}</div>`
      : '<div class="param-empty">Sem parâmetros — controlado pelo pedal de expressão.</div>';
    const note = key === 'eq'
      ? '<div class="param-note">Em dB: 0 = plano, + realça, − corta.</div>'
      : '';

    return `
      <div style="margin:.55rem 0">
        <div><b>${MODULES[key].label}</b> · ${escapeHtml(mod.type)}</div>
        ${list}${note}
      </div>`;
  }).join('');

  return `
    ${chips}
    <h3>Cadeia</h3>
    <ol>${chain}</ol>
    <h3>Parâmetros por módulo</h3>
    ${params}
    <h3>Como gravar no GE100</h3>
    <ol>
      <li>Gire <code>MODE</code> até o módulo e use <code>VALUE</code> para escolher o tipo.</li>
      <li>Pressione <code>VALUE</code> para entrar nos parâmetros e gire para ajustar cada valor.</li>
      <li>Use <code>PATCH ▼</code> para ligar/desligar o módulo.</li>
      <li>Repita para todos os módulos ligados.</li>
      <li>Pressione <code>PEDAL</code> e escolha o alvo do pedal de expressão: <b>${escapeHtml(preset.exp)}</b>.</li>
      <li><code>SAVE</code> → nome → slot <b>${escapeHtml(preset.slot)}</b> → <code>SAVE</code> de novo.</li>
      <li>Se for gravar no PC: <code>SY → OUTPUT = LINE OUT</code>.</li>
    </ol>
    <p class="hint">Os nomes podem aparecer abreviados no display. Siga a ordem dos módulos e ajuste de ouvido.</p>`;
}

export function buildRecipeText(preset) {
  const lines = [];
  lines.push(`PRESET: ${preset.name || 'SEM NOME'}`);
  lines.push(`SLOT: ${preset.slot}`);
  lines.push(`PEDAL EXP: ${preset.exp}`);
  lines.push('');
  lines.push('CADEIA');
  MODULE_ORDER.forEach((key, index) => {
    const mod = preset.modules[key];
    lines.push(`${index + 1}. ${MODULES[key].label} — ${mod.enabled ? mod.type : 'desligado'}`);
  });
  lines.push('');
  lines.push('PARÂMETROS');
  MODULE_ORDER.forEach((key) => {
    const mod = preset.modules[key];
    if (!mod.enabled) return;
    lines.push(`${MODULES[key].label} · ${mod.type}`);
    const meta = new Map(paramsFor(key, mod.type).map((param) => [param.name, param]));
    const entries = Object.entries(mod.params || {});
    if (!entries.length) {
      lines.push('  (sem parâmetros — controlado pelo pedal EXP)');
    } else {
      entries.forEach(([name, value]) => {
        lines.push(`  ${name}: ${formatParamValue(meta.get(name), value, { unit: true })}`);
      });
      if (key === 'eq') lines.push('  (dB: 0 = plano, + realça, - corta)');
    }
    lines.push('');
  });
  lines.push('COMO GRAVAR NO GE100');
  lines.push('1. Gire MODE até o módulo e use VALUE para escolher o tipo.');
  lines.push('2. Pressione VALUE para entrar nos parâmetros e ajuste cada valor.');
  lines.push('3. Use PATCH ▼ para ligar/desligar o módulo.');
  lines.push(`4. Pressione PEDAL e escolha o alvo do pedal de expressão: ${preset.exp}.`);
  lines.push(`5. SAVE → nome → slot ${preset.slot} → SAVE de novo.`);
  return lines.join('\n');
}
