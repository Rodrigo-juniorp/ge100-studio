import { initPresetLab } from './preset-lab.js';
import { initToneScope } from './tone-scope.js';
import { initHardwareLab } from './hardware-lab.js';

const tabs = [...document.querySelectorAll('.tab')];
const panels = [...document.querySelectorAll('.tab-panel')];

function activateTab(name) {
  tabs.forEach((tab) => tab.classList.toggle('is-active', tab.dataset.tab === name));
  panels.forEach((panel) => panel.classList.toggle('is-active', panel.id === `tab-${name}`));

  if (name === 'tone') {
    // o canvas é dimensionado quando visível; redimensiona ao entrar na aba
    window.dispatchEvent(new Event('resize'));
  }
}

tabs.forEach((tab) => {
  tab.addEventListener('click', () => activateTab(tab.dataset.tab));
});

// Suporte a hash: #tone, #hardware, #docs
const initial = location.hash.replace('#', '');
if (initial && panels.some((p) => p.id === `tab-${initial}`)) {
  activateTab(initial);
}

initPresetLab();
initToneScope();
initHardwareLab();

// Aviso único de contexto seguro para Web Audio / Web Serial
if (!window.isSecureContext) {
  console.warn('GE100 Studio: rode em localhost ou HTTPS para liberar áudio e serial.');
}
