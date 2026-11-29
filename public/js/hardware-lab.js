import { toast, download } from './ui.js';

const refs = {};
let port = null;
let reader = null;
let keepReading = false;
let logLines = [];
const MAX_LINES = 4000;

export function initHardwareLab() {
  refs.connect = document.getElementById('serialConnect');
  refs.disconnect = document.getElementById('serialDisconnect');
  refs.baud = document.getElementById('baudRate');
  refs.log = document.getElementById('serialLog');
  refs.input = document.getElementById('serialInput');
  refs.mode = document.getElementById('sendMode');
  refs.newline = document.getElementById('appendNewline');
  refs.send = document.getElementById('serialSend');
  refs.clear = document.getElementById('clearLog');
  refs.save = document.getElementById('saveLog');
  refs.status = document.getElementById('serialStatus');
  refs.hint = document.getElementById('serialHint');

  if (!refs.connect) return;

  const supported = 'serial' in navigator;
  if (!supported) {
    refs.connect.disabled = true;
    refs.hint.innerHTML =
      'Web Serial não está disponível neste navegador. Use <strong>Chrome</strong> ou <strong>Edge</strong> no desktop, em <code>localhost</code> ou HTTPS.';
    appendLog('sys', 'Web Serial indisponível. Use Chrome/Edge em localhost.');
    return;
  }

  refs.connect.addEventListener('click', connect);
  refs.disconnect.addEventListener('click', disconnect);
  refs.send.addEventListener('click', send);
  refs.clear.addEventListener('click', () => {
    logLines = [];
    refs.log.textContent = '';
  });
  refs.save.addEventListener('click', saveLog);
  refs.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      send();
    }
  });

  appendLog('sys', 'Pronto. Conecte o adaptador USB-TTL (3,3 V) e clique em Conectar.');
}

async function connect() {
  try {
    port = await navigator.serial.requestPort();
    await port.open({ baudRate: Number(refs.baud.value), dataBits: 8, stopBits: 1, parity: 'none' });

    keepReading = true;
    refs.connect.disabled = true;
    refs.disconnect.disabled = false;
    refs.send.disabled = false;
    refs.baud.disabled = true;
    setStatus('on', 'Serial: conectado');
    appendLog('sys', `Conectado a ${Number(refs.baud.value)} baud.`);
    toast('Serial conectado.', 'success');

    readLoop();
  } catch (err) {
    if (err?.name === 'NotFoundError') {
      appendLog('sys', 'Seleção de porta cancelada.');
      return;
    }
    console.error(err);
    appendLog('err', `Falha ao abrir a porta: ${err.message || err}`);
    toast('Não consegui abrir a porta serial.', 'error');
  }
}

async function readLoop() {
  const decoder = new TextDecoder();
  let buffer = '';

  while (keepReading && port?.readable) {
    try {
      reader = port.readable.getReader();
      while (keepReading) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;

        buffer += decoder.decode(value, { stream: true });
        let index = buffer.indexOf('\n');
        while (index >= 0) {
          const line = buffer.slice(0, index).replace(/\r$/, '');
          buffer = buffer.slice(index + 1);
          appendLog('rx', line);
          index = buffer.indexOf('\n');
        }
      }
    } catch (err) {
      if (keepReading) appendLog('err', `Leitura interrompida: ${err.message || err}`);
    } finally {
      try { reader.releaseLock(); } catch { /* noop */ }
      reader = null;
    }
  }

  if (buffer.trim()) appendLog('rx', buffer.trim());
}

async function disconnect() {
  keepReading = false;

  try {
    if (reader) await reader.cancel();
  } catch { /* noop */ }

  // deixa o readLoop liberar o lock antes de fechar
  await nextTick();

  try {
    if (port) await port.close();
  } catch { /* noop */ }

  port = null;
  reader = null;
  refs.connect.disabled = false;
  refs.disconnect.disabled = true;
  refs.send.disabled = true;
  refs.baud.disabled = false;
  setStatus('idle', 'Serial: desconectado');
  appendLog('sys', 'Desconectado.');
}

// libera o lock do reader antes de fechar a porta
function nextTick() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function send() {
  if (!port?.writable) return;

  const raw = refs.input.value;
  if (!raw.trim()) return;

  let bytes;

  if (refs.mode.value === 'hex') {
    const clean = raw.replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '');
    if (clean.length % 2 !== 0) {
      toast('Hex precisa de um número par de dígitos.', 'error');
      return;
    }
    bytes = new Uint8Array(clean.match(/.{2}/g)?.map((pair) => parseInt(pair, 16)) || []);
  } else {
    const text = raw + (refs.newline.checked ? '\n' : '');
    bytes = new TextEncoder().encode(text);
  }

  const writer = port.writable.getWriter();
  try {
    await writer.write(bytes);
    const shown = refs.mode.value === 'hex'
      ? [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' ')
      : raw;
    appendLog('tx', shown);
    refs.input.value = '';
  } catch (err) {
    console.error(err);
    appendLog('err', `Falha no envio: ${err.message || err}`);
    toast('Falha ao enviar.', 'error');
  } finally {
    writer.releaseLock();
  }
}

function appendLog(kind, text) {
  if (!refs.log) return;

  const stamp = new Date().toLocaleTimeString('pt-BR', { hour12: false });
  const prefix = kind === 'rx' ? '←' : kind === 'tx' ? '→' : kind === 'err' ? '!' : '·';
  const line = `[${stamp}] ${prefix} ${text}`;

  logLines.push({ kind, line });
  if (logLines.length > MAX_LINES) logLines.shift();

  const atBottom = refs.log.scrollHeight - refs.log.scrollTop - refs.log.clientHeight < 40;
  const span = document.createElement('span');
  span.className = kind;
  span.textContent = `${line}\n`;
  refs.log.appendChild(span);

  while (refs.log.childElementCount > MAX_LINES) {
    refs.log.firstElementChild?.remove();
  }

  if (atBottom) refs.log.scrollTop = refs.log.scrollHeight;
}

function saveLog() {
  if (!logLines.length) {
    toast('O log está vazio.', 'error');
    return;
  }
  const text = logLines.map((entry) => entry.line).join('\n');
  download('ge100-uart-log.txt', text, 'text/plain');
  toast('Log salvo.', 'success');
}

function setStatus(state, text) {
  if (!refs.status) return;
  refs.status.textContent = text;
  refs.status.className = 'badge' + (state === 'on' ? ' is-on' : state === 'error' ? ' is-error' : '');
}
