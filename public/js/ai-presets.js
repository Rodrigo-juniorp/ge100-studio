import {
  MODULE_ORDER,
  MODULES,
  paramsFor,
  defaultsFor,
  TEMPLATES,
  applyTemplate,
  normalizePreset,
  EQ_DB_RANGE,
} from './catalog.js';

const SETTINGS_KEY = 'ge100-studio:ai-settings:v1';
const KEY_BACKUP_KEY = 'ge100-studio:ai-key-backup:v1';

export const AI_PROVIDERS = {
  local: {
    label: 'Offline (sem chave)',
    endpoint: '',
    models: [],
  },
  ovh: {
    label: 'OVHcloud (IA sem chave)',
    endpoint: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions',
    requiresKey: false,
    keyUrl: '',
    models: [
      { id: 'gpt-oss-20b', label: 'GPT OSS 20B (rápido)' },
      { id: 'Qwen3.8-27B', label: 'Qwen 3.8 27B' },
      { id: 'Qwen3.5-9B', label: 'Qwen 3.5 9B' },
    ],
  },
  groq: {
    label: 'Groq (grátis)',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    requiresKey: true,
    keyUrl: 'https://console.groq.com/keys',
    models: [
      { id: 'openai/gpt-oss-20b', label: 'GPT OSS 20B (rápido)' },
      { id: 'openai/gpt-oss-120b', label: 'GPT OSS 120B' },
      { id: 'qwen/qwen3.8-27b', label: 'Qwen 3.8 27B' },
    ],
  },
  gemini: {
    label: 'Gemini (grátis)',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    requiresKey: true,
    keyUrl: 'https://aistudio.google.com/app/apikey',
    models: [
      { id: 'gemini-3.5-flash-lite', label: 'Flash Lite (rápido)' },
      { id: 'gemini-2.5-flash', label: 'Flash 2.5' },
      { id: 'gemini-3.8-flash', label: 'Flash 3.8' },
    ],
  },
};

export function loadAiSettings() {
  const fallback = { provider: 'local', model: 'openai/gpt-oss-20b', key: '' };
  let data = {};
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) data = JSON.parse(raw) || {};
  } catch {
    // config corrompida: começa do fallback, mas ainda tenta recuperar a chave
  }

  let key = typeof data.key === 'string' ? data.key : '';
  if (!key) {
    // segurança extra: se o localStorage falhou, a chave pode estar no backup da sessão
    try {
      key = sessionStorage.getItem(KEY_BACKUP_KEY) || '';
    } catch {
      // storage indisponível
    }
  }

  const provider = AI_PROVIDERS[data.provider] ? data.provider : 'local';
  return {
    provider,
    model: typeof data.model === 'string' ? data.model : fallback.model,
    key,
  };
}

export function saveAiSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // storage indisponível: o backup abaixo ainda pode valer para esta aba
  }
  try {
    if (settings.key) sessionStorage.setItem(KEY_BACKUP_KEY, settings.key);
    else sessionStorage.removeItem(KEY_BACKUP_KEY);
  } catch {
    // storage indisponível
  }
}

function decodeText(value) {
  const area = document.createElement('textarea');
  area.innerHTML = String(value || '');
  return area.value.trim();
}

export async function fetchVideoInfo(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Link inválido.');
  }
  if (!/^https?:$/.test(url.protocol)) throw new Error('Use um link http(s).');

  const endpoint = `https://noembed.com/embed?url=${encodeURIComponent(url.href)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(endpoint, { signal: controller.signal });
    if (!response.ok) throw new Error(`serviço respondeu ${response.status}`);
    const data = await response.json();
    if (data?.error) throw new Error(String(data.error));
    const title = decodeText(data.title);
    const author = decodeText(data.author_name);
    if (!title && !author) throw new Error('nenhum título encontrado');
    return {
      url: url.href,
      title,
      author,
      provider: decodeText(data.provider_name),
    };
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error('tempo esgotado ao ler o vídeo');
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export function describeVideo(info) {
  if (!info) return '';
  const title = info.title || 'Vídeo sem título';
  const channel = info.author ? ` — canal ${info.author}` : '';
  return `Vídeo identificado: "${title}"${channel} (título/canal; use “Analisar som do vídeo” para medir o áudio ou carregue um arquivo).`;
}

// Descobre o player embutido do link informado.
export function videoEmbed(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;

  const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '');

  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0] || '';
    if (/^[\w-]{11}$/.test(id)) {
      return { provider: 'youtube', id, embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&enablejsapi=1` };
    }
    return null;
  }

  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
    const parts = url.pathname.split('/').filter(Boolean);
    let id = url.searchParams.get('v') || '';
    if (!id && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) id = parts[1] || '';
    if (/^[\w-]{11}$/.test(id)) {
      return { provider: 'youtube', id, embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&enablejsapi=1` };
    }
    return null;
  }

  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = url.pathname.split('/').filter(Boolean).find((part) => /^\d+$/.test(part));
    if (id) {
      return { provider: 'vimeo', id, embedUrl: `https://player.vimeo.com/video/${id}?api=1` };
    }
    return null;
  }

  return { provider: 'link', id: '', embedUrl: '', url: url.href };
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const PROFILES = [
  {
    id: 'slash',
    test: /slash|guns|gnr|appetite|sweet child|november rain|hard rock oitentista/i,
    name: 'SLASH STYLE',
    template: 'rock',
    exp: 'WAH',
    explanation: 'Overdrive quente em amp britânico, wah no pedal de expressão, EQ com presença e reverb de sala. Uma aproximação do timbre clássico de hard rock.',
    modules: {
      fx: { type: 'Pedal Wah', enabled: true, params: {} },
      ds: { type: 'Vintage OD', enabled: true, params: { Volume: 70, Gain: 38, Tone: 58 } },
      amp: { type: 'British 800', enabled: true, params: { Level: 62, Gain: 64, Low: 55, High: 62 } },
      ns: { type: 'Noise Gate', enabled: true, params: { Threshold: 32 } },
      eq: { type: '3-Band EQ', enabled: true, params: { 160: 1, 800: 2, '3.2K': 3 } },
      mod: { enabled: false },
      dly: { type: 'Analog', enabled: true, params: { Time: 35, Feedback: 25, Level: 20 } },
      rev: { type: 'Room', enabled: true, params: { Decay: 32, Level: 22 } },
    },
  },
  {
    id: 'worship-metal',
    test: /worship|louvor|adoracao|metal crist|cristao|gospel metal|metal gospel/i,
    name: 'WORSHIP MTL',
    template: 'metal',
    exp: 'REVERB',
    explanation: 'Ganho tight de metal com gate cerrado e graves controlados, combinado com delay e reverb de igreja para dar o espaço do worship. EXP em REVERB para swells.',
    modules: {
      fx: { type: 'Compressor', enabled: true, params: { Volume: 58, Attack: 22, Sustain: 48 } },
      ds: { type: 'Metal Club', enabled: true, params: { Volume: 64, Gain: 48, Tone: 62 } },
      amp: { type: 'USA Black', enabled: true, params: { Level: 60, Gain: 70, Low: 40, High: 65 } },
      ns: { enabled: true, params: { Threshold: 48 } },
      eq: { enabled: true, params: { 160: -2, 800: 2, '3.2K': 3 } },
      mod: { enabled: false },
      dly: { type: 'Digital', enabled: true, params: { Time: 42, Feedback: 28, Level: 26 } },
      rev: { type: 'Church', enabled: true, params: { Decay: 74, Level: 36 } },
    },
  },
  {
    id: 'metallica',
    test: /metallica|thrash|slayer|iron maiden|megadeth/i,
    name: 'THRASH',
    template: 'metal',
    exp: 'GAIN',
    explanation: 'Alto ganho com distorção de metal, noise gate cerrado para palm mute e EQ com graves controlados para manter a definição.',
    modules: {
      fx: { type: 'Compressor', enabled: true, params: { Volume: 62, Attack: 20, Sustain: 55 } },
      ds: { type: 'Metal Man', enabled: true, params: { Volume: 65, Gain: 55, Tone: 60 } },
      amp: { type: 'USA Black', enabled: true, params: { Level: 60, Gain: 78, Low: 42, High: 66 } },
      ns: { enabled: true, params: { Threshold: 52 } },
      eq: { enabled: true, params: { 160: -2, 800: 0, '3.2K': 4 } },
      mod: { enabled: false },
      dly: { enabled: false },
      rev: { type: 'Hall', enabled: true, params: { Decay: 28, Level: 12 } },
    },
  },
  {
    id: 'hendrix',
    test: /hendrix|fuzz|psychedelic|psicodel/i,
    name: 'FUZZ WAH',
    template: 'rock',
    exp: 'WAH',
    explanation: 'Fuzz com wah e um toque de chorus/phaser, amp com ganho médio e reverb para dar espaço ao som.',
    modules: {
      fx: { type: 'Pedal Wah', enabled: true, params: {} },
      ds: { type: 'Face Fuzz', enabled: true, params: { Volume: 62, Gain: 58, Tone: 58 } },
      amp: { type: 'British 30', enabled: true, params: { Level: 60, Gain: 58, Low: 52, High: 60 } },
      ns: { enabled: false },
      eq: { enabled: true, params: { 160: 0, 800: 2, '3.2K': 2 } },
      mod: { type: 'Phaser', enabled: true, params: { Rate: 28, Depth: 35 } },
      dly: { type: 'Analog', enabled: true, params: { Time: 38, Feedback: 30, Level: 24 } },
      rev: { type: 'Room', enabled: true, params: { Decay: 42, Level: 28 } },
    },
  },
  {
    id: 'nirvana',
    test: /nirvana|grunge|kurt|smells like|nevermind/i,
    name: 'GRUNGE',
    template: 'punk',
    exp: 'GAIN',
    explanation: 'Distorção áspera mas com corpo, amp britânico saturado e reverb curto — típico do grunge dos anos 90.',
    modules: {
      fx: { type: 'Compressor', enabled: false },
      ds: { type: 'Blink Drive', enabled: true, params: { Volume: 68, Gain: 48, Tone: 52 } },
      amp: { type: 'British 800', enabled: true, params: { Level: 62, Gain: 68, Low: 52, High: 56 } },
      ns: { enabled: true, params: { Threshold: 36 } },
      eq: { enabled: true, params: { 160: 0, 800: 1, '3.2K': 1 } },
      mod: { enabled: false },
      dly: { enabled: false },
      rev: { type: 'Room', enabled: true, params: { Decay: 26, Level: 18 } },
    },
  },
  {
    id: 'clapton',
    test: /clapton|bb king|stevie ray|blues clássico|blues classico/i,
    name: 'BLUES CREAM',
    template: 'blues',
    exp: 'GAIN',
    explanation: 'Overdrive de baixo ganho em amp britânico, médios em destaque e reverb discreto — timbre de blues com sustain cantado.',
    modules: {
      fx: { type: 'Compressor', enabled: true, params: { Volume: 58, Attack: 35, Sustain: 42 } },
      ds: { type: 'Tube Drive', enabled: true, params: { Volume: 66, Gain: 28, Tone: 55 } },
      amp: { type: 'British 30', enabled: true, params: { Level: 62, Gain: 52, Low: 48, High: 54 } },
      ns: { enabled: false },
      eq: { enabled: true, params: { 160: 0, 800: 3, '3.2K': 1 } },
      mod: { enabled: false },
      dly: { type: 'Analog', enabled: false },
      rev: { type: 'Room', enabled: true, params: { Decay: 30, Level: 20 } },
    },
  },
  {
    id: 'lofi',
    test: /lo.?fi|bitcrush|8.?bit|chip|vaporwave/i,
    name: 'LO-FI',
    template: 'ambient',
    exp: 'REVERB',
    explanation: 'Redução de bits e taxa de amostragem, chorus e delay longo para um som sujo, atmosférico e lo-fi.',
    modules: {
      fx: { type: 'Drop Bit', enabled: true, params: { 'Sample Rate': 32, 'Bit Depth': 30 } },
      ds: { enabled: false },
      amp: { type: 'Jazz Clean', enabled: true, params: { Level: 58, Gain: 22, Low: 48, High: 48 } },
      ns: { enabled: false },
      eq: { enabled: true, params: { 160: 0, 800: 2, '3.2K': -2 } },
      mod: { type: 'Chorus', enabled: true, params: { Rate: 12, Depth: 42 } },
      dly: { type: 'Tape Echo', enabled: true, params: { Time: 52, Feedback: 42, Level: 32 } },
      rev: { type: 'Mod', enabled: true, params: { Decay: 62, Level: 32 } },
    },
  },
];

const STYLE_HINTS = [
  { id: 'clean', test: /limp|clean|cristal|suave|jazz/i },
  { id: 'blues', test: /blues|crunch|clapton/i },
  { id: 'rock', test: /rock|slash|hard rock|clássico|classico/i },
  { id: 'metal', test: /metal|thrash|metallica/i },
  { id: 'lead', test: /solo|lead|sustain/i },
  { id: 'ambient', test: /ambient|atmosfer|dream|pad|shoegaze/i },
  { id: 'punk', test: /punk|ramones/i },
  { id: 'gospel', test: /gospel|louvor|igreja/i },
  { id: 'djent', test: /djent|meshuggah|progressivo/i },
  { id: 'surf', test: /surf|praia|beach/i },
  { id: 'funk', test: /funk|funky/i },
  { id: 'country', test: /country|tele|nashville/i },
  { id: 'acoustic', test: /ac.stic|viol.o|nylon|madeira/i },
];

function patchModule(preset, key, cfg) {
  if (!cfg) return;
  const current = preset.modules[key];
  preset.modules[key] = {
    type: cfg.type || current.type,
    enabled: cfg.enabled === undefined ? current.enabled : Boolean(cfg.enabled),
    params: { ...current.params, ...(cfg.params || {}) },
  };
}

function setType(preset, key, type, params = {}) {
  preset.modules[key] = {
    type,
    enabled: true,
    params: { ...defaultsFor(key, type), ...params },
  };
}

function titleFromDescription(description) {
  const stop = new Set(['um', 'uma', 'efeito', 'igual', 'ao', 'a', 'do', 'da', 'de', 'com', 'bem', 'muito', 'tipo', 'som']);
  const words = normalizeText(description)
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !stop.has(word))
    .slice(0, 2);
  return (words.join(' ') || 'MEU TOM').toUpperCase().slice(0, 12);
}

// Nome sempre pronto para digitar no pedal: sem acento, sem símbolo, maiúsculo e curto.
export function cleanPresetName(raw, description = '') {
  const safe = normalizeText(raw)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, 12)
    .trim();
  return safe || titleFromDescription(description);
}

function applyModifiers(preset, description, notes, { skipTone = false } = {}) {
  const text = normalizeText(description);
  const has = (re) => re.test(text);
  const eq = preset.modules.eq.params;
  const amp = preset.modules.amp.params;
  const ds = preset.modules.ds;
  const ns = preset.modules.ns;
  const rev = preset.modules.rev;
  const dly = preset.modules.dly;
  const fx = preset.modules.fx;
  const mod = preset.modules.mod;

  if (!skipTone) {
    if (has(/sem distor|muito limp|super clean|cristalino/)) {
      ds.enabled = false;
      amp.Gain = Math.min(amp.Gain, 28);
      notes.push('distorção desligada para manter o som limpo');
    } else if (has(/crunch|levemente distor|overdrive leve/)) {
      setType(preset, 'ds', 'Tube Drive', { Volume: 68, Gain: 28, Tone: 55 });
      notes.push('overdrive de baixo ganho para crunch');
    } else if (has(/alta ganho|muito distor|ultra distor/)) {
      ds.enabled = true;
      ds.params.Gain = Math.max(ds.params.Gain ?? 0, 62);
      ns.enabled = true;
      ns.params.Threshold = Math.max(ns.params.Threshold ?? 0, 48);
      notes.push('ganho alto com noise gate para manter a definição');
    }

    if (has(/muito brilhante|super agudo|bem claro|muito claro/)) {
      eq['3.2K'] = Math.min(EQ_DB_RANGE, eq['3.2K'] + 2);
      amp.High = Math.min(100, amp.High + 8);
      notes.push('mais presença nos agudos');
    } else if (has(/escuro|abafado|sombrio|quente|suave/)) {
      eq['3.2K'] = Math.max(-EQ_DB_RANGE, eq['3.2K'] - 2);
      amp.High = Math.max(0, amp.High - 8);
      amp.Low = Math.min(100, amp.Low + 5);
      notes.push('agudos cortados para um timbre mais escuro');
    }

    if (has(/muito grave|gordo|encorpado|grosso/)) {
      eq['160'] = Math.min(EQ_DB_RANGE, eq['160'] + 2);
      amp.Low = Math.min(100, amp.Low + 8);
      notes.push('graves reforçados');
    }
  }

  if (has(/sem reverb|bem seco|totalmente seco/)) {
    rev.enabled = false;
    notes.push('reverb desligado');
  } else if (has(/muito reverb|reverb grande|catedral|igreja|church|hall/) && rev.type !== 'Church') {
    const church = has(/igreja|church|catedral/);
    setType(preset, 'rev', church ? 'Church' : 'Hall', church
      ? { Decay: 74, Level: 36 }
      : { Decay: 68, Level: 34 });
    notes.push(church ? 'reverb de igreja com decay longo' : 'reverb de hall com decay longo');
  }

  if (has(/sem delay|sem eco/)) {
    dly.enabled = false;
    notes.push('delay desligado');
  } else if (has(/delay|eco/)) {
    dly.enabled = true;
    dly.params.Level = Math.max(dly.params.Level ?? 0, 32);
    notes.push('delay adicionado');
  }

  if (has(/wah/)) {
    setType(preset, 'fx', 'Pedal Wah');
    preset.exp = 'WAH';
    notes.push('wah no pedal de expressão');
  } else if (has(/comprim|compress/)) {
    setType(preset, 'fx', 'Compressor', { Volume: 60, Attack: 30, Sustain: 50 });
    notes.push('compressor para nivelar as notas');
  }

  const modTypes = [
    [/chorus/, 'Chorus'],
    [/flanger/, 'Flanger'],
    [/phaser/, 'Phaser'],
    [/tremolo/, 'Tremolo'],
  ];
  for (const [re, type] of modTypes) {
    if (has(re)) {
      setType(preset, 'mod', type, { Rate: 28, Depth: 40 });
      notes.push(`${type.toLowerCase()} na modulação`);
      break;
    }
  }

  if (has(/sem ruído|sem ruido|noise gate|bem tight|tight/)) {
    ns.enabled = true;
    ns.params.Threshold = Math.max(ns.params.Threshold ?? 0, 50);
    notes.push('noise gate mais cerrado');
  }

  if (has(/oitava|octave/)) {
    preset.exp = 'OCTAVE UP';
    notes.push('pedal de expressão com oitava');
  }

  if (has(/ac.stic|viol.o/)) {
    preset.exp = 'VOLUME';
  }
}

export function generateLocal(description, currentPreset, videoHint = '', nameSeed = '') {
  const combined = `${description} ${videoHint}`.trim();
  const text = normalizeText(combined);
  const profile = PROFILES.find((item) => item.test.test(text));
  const templateId = profile?.template || STYLE_HINTS.find((item) => item.test.test(text))?.id || 'rock';
  const template = TEMPLATES.find((item) => item.id === templateId) || TEMPLATES.find((item) => item.id === 'rock');
  const preset = applyTemplate(template);
  const notes = [];

  if (profile) {
    for (const key of MODULE_ORDER) patchModule(preset, key, profile.modules[key]);
    if (profile.exp) preset.exp = profile.exp;
    notes.push(profile.explanation);
  } else {
    notes.push(`Base ${template.label.toLowerCase()} escolhida a partir da descrição.`);
  }

  const seed = nameSeed || description;
  const name = cleanPresetName(profile?.name || titleFromDescription(seed), seed);
  preset.name = name;
  preset.slot = currentPreset?.slot || 'U01';
  applyModifiers(preset, combined, notes, { skipTone: Boolean(profile) });

  return {
    preset: normalizePreset(preset),
    name,
    explanation: notes.join(' '),
    source: 'local',
  };
}

function catalogDescription() {
  const lines = ['Módulos na ordem fixa: ' + MODULE_ORDER.join(' → ')];
  for (const key of MODULE_ORDER) {
    const meta = MODULES[key];
    lines.push(`${key} (${meta.title}): ${meta.types.join(' | ')}`);
    const groups = new Map();
    for (const type of meta.types) {
      const names = paramsFor(key, type)
        .map((param) => (param.unit
          ? `${param.name} [${param.min}..${param.max} ${param.unit}]`
          : param.name))
        .join(', ') || 'nenhum';
      if (!groups.has(names)) groups.set(names, []);
      groups.get(names).push(type);
    }
    for (const [names, types] of groups) {
      lines.push(`  parâmetros [${names}] em: ${types.join(', ')}`);
    }
  }
  return lines.join('\n');
}

function buildMessages(description, currentPreset, videoHint = '', audioHint = '', nameHint = '') {
  const system = [
    'Você é um engenheiro de timbre para o Mooer GE100 clássico (2015).',
    'Traduza a descrição do usuário em um preset executável no pedal.',
    'Se o usuário informar um vídeo, use apenas título e canal recebidos; você NÃO tem acesso ao áudio nem ao vídeo.',
    'Se houver uma análise espectral do áudio, ela foi medida localmente no navegador: use os números para ajustar graves, médios, agudos, ganho e gate.',
    'Responda APENAS com um objeto JSON válido, sem markdown e sem texto fora do JSON.',
    'Formato exato: {"name":"...","exp":"...","explanation":"...","modules":{"fx":{"type":"...","enabled":true,"params":{"...":50}},"ds":{...},"amp":{...},"ns":{...},"eq":{...},"mod":{...},"dly":{...},"rev":{...}}}',
    'Use somente os 8 módulos e os tipos do catálogo. Não invente tipos nem parâmetros.',
    'Valores de parâmetro: inteiros de 0 a 100. Exceção: o EQ (160, 800, 3.2K) usa dB inteiros de -12 a +12; 0 = plano, positivo realça e negativo corta.',
    'name: até 12 caracteres, maiúsculas, sem acentos, sem símbolos — será digitado no display do pedal.',
    'exp: VOLUME, WAH, GAIN, MOD, REVERB, OCTAVE UP ou OCTAVE DOWN.',
    'explanation: 1 a 3 frases em português explicando as escolhas.',
    'Se o usuário citar um artista, traduza o timbre conhecido para os módulos disponíveis; não tente copiar um preset proprietário.',
    'Para estilos híbridos (ex.: "worship metálico"), combine características em vez de escolher só um estilo: ganho e noise gate de metal com delay e reverb de igreja, mantendo definição nos médios.',
    'Catálogo do GE100:',
    catalogDescription(),
  ].join('\n');

  const user = [
    `Descrição do som desejado: ${description}`,
    ...(nameHint ? [`Sugestão de nome para o preset (pode ajustar, mantendo o limite de 12 caracteres): ${nameHint}`] : []),
    ...(videoHint ? [`Metadados do vídeo informado (sem áudio): ${videoHint}`] : []),
    ...(audioHint ? [`Análise espectral real do áudio (medida local): ${audioHint}`] : []),
    `Preset atual no editor (referência; você pode mudar tudo): ${JSON.stringify({
      name: currentPreset?.name,
      exp: currentPreset?.exp,
      modules: currentPreset?.modules,
    })}`,
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

function extractJson(content) {
  let text = String(content || '').trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('A IA não devolveu um JSON válido.');
  return JSON.parse(text.slice(start, end + 1));
}

export async function generateRemote(description, { provider, model, key, currentPreset, videoHint = '', audioHint = '', nameHint = '' }) {
  const meta = AI_PROVIDERS[provider];
  if (!meta?.endpoint) throw new Error('Provedor de IA inválido.');
  if (meta.requiresKey && !key) throw new Error('Informe a chave da API para usar este provedor.');

  const headers = { 'Content-Type': 'application/json' };
  // O modo anônimo do OVH rejeita qualquer header Authorization.
  if (meta.requiresKey && key) headers.Authorization = `Bearer ${key}`;
  const usedModel = model || meta.models[0]?.id || '';

  let response;
  try {
    response = await fetch(meta.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: usedModel,
        temperature: 0.4,
        max_tokens: 2000,
        messages: buildMessages(description, currentPreset, videoHint, audioHint, nameHint),
      }),
    });
  } catch (err) {
    throw new Error('Não foi possível contatar a IA: ' + (err?.message || 'falha de rede'));
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    if (response.status === 429) {
      throw new Error('Limite gratuito atingido. Aguarde cerca de 1 minuto, use outro provedor ou escolha o modo offline.');
    }
    throw new Error(`IA respondeu ${response.status}: ${body.slice(0, 160)}`);
  }

  const data = await response.json().catch(() => null);
  const content = data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('Resposta vazia da IA.');

  const parsed = extractJson(content);
  if (!parsed.modules || typeof parsed.modules !== 'object') {
    throw new Error('A IA não devolveu os módulos do preset. Tente outra descrição.');
  }
  const name = cleanPresetName(parsed.name, nameHint || description);
  return {
    preset: normalizePreset({ ...parsed, name, slot: currentPreset?.slot || 'U01' }),
    name,
    explanation: typeof parsed.explanation === 'string' ? parsed.explanation : 'Preset sugerido pela IA.',
    source: provider,
    model: usedModel,
  };
}
