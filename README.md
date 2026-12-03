# GE100 Studio

Ferramenta local para o **Mooer GE100 clássico (2015)**: monta presets com receita para digitar no pedal, ouve o pedal pela entrada de linha do PC e serve de console UART para recon de hardware.

> **Importante:** o GE100 clássico não tem USB, MIDI nem Bluetooth. A entrada azul da placa-mãe é **line-in analógico** (som entra, nada sai). Não existe software que troque presets no pedal sem modificação de hardware.

## Requisitos

- Node.js 18+ (testado com Node 26)
- Chrome ou Edge no desktop (Web Serial e Web Audio)
- Cabo P2 estéreo ou adaptador para ligar o pedal na placa de som

## Como rodar

```powershell
cd ge100-studio
node server.js
```

Abra **http://localhost:5173**.

Também funciona com `npm start` (se o npm estiver liberado no PowerShell).

**Demo online:** https://rodrigo-juniorp.github.io/ge100-studio/ (GitHub Pages, HTTPS — Web Audio e Web Serial funcionam; o `server.js` não é necessário).

## As três frentes

### 1. Preset Lab

- Monte a cadeia **FX → DS → AMP → NS → EQ → MOD → DLY → REV** com sliders de 0-100 (o EQ usa dB, de -12 a +12).
- Templates prontos: Clean, Blues, Rock, Metal, Lead, Ambient, Punk, Gospel, Djent, Surf, Funk, Country e Acoustic.
- Gera a **receita passo a passo** para programar no pedal, com nome, slot U01–U80 e alvo do pedal de expressão.
- **Modo programação**: guia o usuário módulo por módulo (MODE, VALUE, PATCH ▼ e valores), com barra de progresso e checkpoints salvos no navegador.
- **Biblioteca**: salva vários presets no navegador, com busca, carregar, duplicar, excluir, importar e exportar backup em JSON.
- **Comparar A/B**: captura duas versões do preset, mostra as diferenças lado a lado (módulos e parâmetros) e carrega A ou B com um clique.
- **Gerador por descrição**: escreva algo como "um efeito igual ao Slash" e o app monta o preset. Três modos: offline (por regras, sem chave), OVHcloud (IA real sem chave, 2 req/min) e Groq/Gemini (IA real com chave gratuita salva só no navegador). A descrição é validada contra o catálogo do pedal antes de virar preset. Se a IA online falhar (limite ou chave inválida), o app aplica o gerador offline e avisa o motivo. **Link de vídeo**: o player é embutido na página (YouTube/Vimeo), o app lê título e canal para identificar artista/música e o botão **Analisar som do vídeo e aplicar** grava 10 s do áudio da aba, mede o som e já monta o efeito — com um clique. O resultado mostra explicitamente qual IA foi usada — ou se foi o modo offline. **Análise de áudio local**: carregue um MP3/WAV/OGG/M4A (ou um vídeo MP4/WebM) e o app mede graves, médios, agudos, centroide e dinâmica no próprio navegador, sem enviar o áudio para lugar nenhum. Também dá para **capturar o áudio da aba** manualmente (Chrome/Edge: marque "compartilhar áudio"), inclusive do player do YouTube, e salvar essa gravação em `.webm`. O preset final combina a descrição, os metadados do vídeo e as medidas reais do áudio. Estilos híbridos como "worship metálico" são combinados: ganho e gate de metal com delay e reverb de igreja. No mesmo instante em que o efeito é gerado, o app cria o nome do preset (maiúsculo, sem acentos, até 12 caracteres), já preenche o campo **Nome** e mostra o nome no resultado com botão **Copiar nome** — pronto para digitar no pedal. Se você não escrever uma descrição, o nome é derivado do título do vídeo (ex.: `RICK ASTLEY`) ou das medidas do áudio (ex.: `TOM GRAVE`). O guia de programação também passa a exigir exatamente esse nome na etapa `SAVE`.
- Copia a receita em texto puro (útil para levar no celular) e imprime.
- Salva/carrega preset individual em JSON.
- O preset atual fica salvo no `localStorage` do navegador.
- A chave da IA é gravada automaticamente enquanto você digita (e com uma cópia de segurança local), sem exibir o valor: o selo **“Chave salva neste navegador ✓”** confirma a persistência. Ela continua indo apenas do navegador direto ao provedor.

Os nomes de parâmetros seguem o manual e a tela do GE100: cada tipo de efeito tem o seu conjunto (ex.: Chorus = Rate, Depth, Level; drives do DS = Volume, Tone, Gain; AMP = Level, Gain, Low, High). O card do módulo mostra esses nomes acima dos sliders, e a aba **Guia** traz a tabela completa por tipo. No **EQ** os valores são em **dB (−12 a +12)**, como no pedal: **0 = plano**, positivo realça e negativo corta. Os demais ranges 0–100 são uma aproximação de edição — confira no display do pedal ao programar.

### 2. Tone Scope

- Captura a saída do pedal pelo line-in, mostra espectro em tempo real (20 Hz–20 kHz).
- Métricas: RMS, pico, clipping, centroide espectral, ruído e crest factor.
- **Analisar agora** compara o balanço das bandas com um alvo (Clean, Blues, Rock, Metal, Lead) e sugere ajustes de knobs (AMP Low/High, EQ 160/800/3.2K, compressor, noise gate).
- Grava 5 segundos em `.webm`.
- Gera sinais de teste: 1 kHz, ruído branco e sweep 20 Hz–20 kHz (saída verde do PC → INPUT do pedal, volume baixo).
- **Guitarra virtual** (`guitar-test.html`): 6 cordas, 10 acordes e riff automático com medidor de saída, para testar o line-in sem instrumento físico. O **Monitor do pedal** mede o que o GE100 devolve pelo line-in e estima balanço de bandas, distorção e rastro; **"Usar análise"** aplica uma cadeia aproximada de EQ (160 Hz / 800 Hz / 3,2 kHz) + drive + reverb à guitarra virtual, com sliders para ajuste fino. Não é uma cópia do DSP do pedal.

### 3. Hardware Lab

- Console serial via **Web Serial** (Chrome/Edge) para ler UART do MCU.
- Taxas de 9600 a 921600 baud, envio em texto ou hex, log exportável.
- Roteiro de recon embutido e aviso de risco.

## Ligação física

| De | Para | Para quê |
|---|---|---|
| Pedal `OUTPUT` | PC **azul** (line-in) | Tone Scope ouvir o pedal |
| PC **verde** (line-out) | Pedal `INPUT` | Sinais de teste passarem pelos efeitos |
| PC **verde** | Pedal `AUX IN` | Só backing track (não passa pelos efeitos) |

No pedal: `SY → OUTPUT = LINE OUT` para ligar na placa de som.

### Habilitar o line-in azul

No PC de referência o codec é **Realtek ALC887** com driver genérico da Microsoft, e o Windows só expõe *Microphone*. Para liberar o *Line In*:

1. Instale o driver Realtek HDA para o ALC887 (Windows 10) e reinicie.
2. Confira em **Sons → Gravação** se apareceu **Line In**.
3. Se não aparecer, a alternativa mais garantida é uma plaquinha USB com entrada line-in.

Sem line-in ativo, o Tone Scope não captura.

## Estrutura

```
ge100-studio/
  server.js              servidor estático mínimo (sem dependências)
  package.json
  public/
    index.html
    styles.css
    js/
      app.js             abas + bootstrap
      catalog.js         catálogo de módulos/efeitos, templates e receita
      preset-lab.js      editor de cadeia, modo programação e persistência
      library.js         biblioteca de presets no navegador
      ab-compare.js      comparação A/B com diff de parâmetros
      tone-scope.js      captura, FFT, métricas e diagnóstico
      hardware-lab.js    console Web Serial
      ui.js              toast, download, helpers
  docs/
    recon-hardware.md        guia detalhado de recon UART/SWD
    manual-ge100-studio.html manual completo de uso (HTML)
    manual-ge100-studio.pdf  manual completo de uso (PDF)
```

## Limitações conhecidas

- Sem USB/MIDI no GE100 clássico: o controle digital exige abrir o pedal e descobrir o protocolo do MCU.
- O manual oficial é baseado em imagens; alguns nomes de parâmetros podem variar no display.
- As fotos internas do FCC (ID `2ATQZ-GE100`) são do **GE100 Pro** (2026, Bluetooth), não do clássico.
- Web Serial exige `localhost` ou HTTPS e navegador Chromium.

## Aviso

Abrir o pedal anula a garantia e pode inutilizá-lo. O Hardware Lab é para leitura e recon; não escreva na flash sem backup completo e sem entender o protocolo. O risco é de quem executa.

## Licença

MIT — veja [LICENSE](LICENSE).
