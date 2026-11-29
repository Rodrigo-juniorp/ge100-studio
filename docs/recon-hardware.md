# Recon de hardware do GE100 clássico

Objetivo: descobrir como o MCU do GE100 guarda e carrega presets, para um dia controlar o pedal por fora (UART, SWD ou emulação dos botões).

> **Risco:** abrir o pedal anula a garantia e qualquer escrita errada pode inutilizá-lo. Este guia é para **leitura e backup**. Não escreva nada sem dump completo e verificado.

## Ferramentas

- Multímetro e pontas finas
- Adaptador **USB-TTL 3,3 V** (nunca 5 V nos pinos do MCU)
- Analisador lógico 8 canais (opcional, mas acelera muito)
- ST-Link V2 ou J-Link + OpenOCD (para SWD)
- CH341A + clip SOIC-8 (se houver EEPROM externa)
- Câmera/microscópio para fotografar a placa
- Fonte de bancada ou o próprio adaptador 9 V do pedal

## Etapa 1 — Abrir e fotografar

1. Desconecte a fonte e espere alguns segundos.
2. Remova os parafusos (inclusive os dos pés) e abra com cuidado; cabos flat podem estar curtos.
3. Fotografe a placa inteira em alta resolução, frente e verso.
4. Anote marcações do CI principal, cristal, memória e conectores.
5. Identifique os pads de programação/debug (grupos de 3–10 ilhas douradas ou furos).

O GE100 usa um MCU ARM (família STM32 é o palpite mais comum em pedais Mooer dessa geração), mas confirme pela marcação antes de assumir.

## Etapa 2 — Mapear alimentação e UART

Com o pedal ligado e o multímetro no modo DC:

1. Ache o GND (continuidade com a carcaça/jaque).
2. Meça os reguladores: espere 3,3 V (às vezes 1,8 V no core).
3. Procure um pad que fica em **3,3 V em repouso** e pisca no boot — candidato a TX.
4. RX normalmente fica em 3,3 V e cai quando chega dados; não é preciso ligá-lo para escutar.

**Primeira conexão (somente escuta):**

- Adaptador USB-TTL em 3,3 V.
- GND do adaptador → GND do pedal.
- RX do adaptador → pad TX do pedal.
- **Não ligue VCC** com o pedal alimentado.
- Abra o Hardware Lab em 115200, 57600 e 38400 e ligue o pedal.

Se aparecer texto de boot, você achou o console. Se aparecer lixo, tente outras taxas e confira se o pad não é SWO.

## Etapa 3 — Capturar o boot

- Salve o log no Hardware Lab (`Salvar log`).
- Procure por: `U-Boot`, `bootloader`, `Press any key`, `shell`, `Mooer`, versão de firmware, comandos de teste.
- Reinicie algumas vezes para ver se o boot é determinístico.
- Se houver prompt, teste comandos somente-leitura: `help`, `?`, `version`, `info`.

## Etapa 4 — SWD (leitura da flash)

SWD costuma estar em 4 pads: `3V3`, `SWDIO`, `SWCLK`, `GND` (às vezes `NRST`).

1. Identifique `SWDIO`/`SWCLK` por continuidade e por padrão de pull-up.
2. Conecte ST-Link: `SWDIO`, `SWCLK`, `GND` e, se necessário, `NRST`. **Não** ligue o 3,3 V do ST-Link se o pedal já estiver alimentado.
3. Use OpenOCD para ler o ID do core:

```bash
openocd -f interface/stlink.cfg -f target/stm32f1x.cfg
```

Ajuste o target para a família real do chip.

4. Antes de qualquer escrita, faça **dois dumps** e compare hashes:

```bash
openocd -f interface/stlink.cfg -f target/stm32f1x.cfg \
  -c "init; dump_image ge100_flash_1.bin 0x08000000 0x40000; shutdown"
```

5. Guarde os dumps fora do computador de trabalho.

## Etapa 5 — EEPROM/SPI flash externa

Muitos multiefeitos guardam presets em EEPROM I²C (24Cxx) ou SPI flash separada.

- Se houver um CI de 8 pinos perto do MCU, leia a marcação (ex.: `24C64`, `25Q32`).
- Com o pedal **desligado**, use CH341A + clip para dump passivo. É o caminho de menor risco para entender o formato dos presets.
- Compare o dump antes/depois de salvar um preset no pedal: os bytes que mudam revelam o layout (nome, slot, módulos, parâmetros).

## Etapa 6 — Entender o formato

Com dois dumps (um preset A, outro B):

1. Faça diff byte a byte.
2. Procure strings ASCII do nome do preset.
3. Mapeie campos: on/off por módulo, tipo, parâmetros de 0–100, alvo do pedal EXP.
4. Valide alterando um parâmetro no pedal e vendo qual byte muda.

Se o protocolo de gravação for descoberto, o próximo passo é uma ponte (Web Serial → comandos) — é o roadmap v0.3 do app.

## Referência: MooerManager

O projeto [ThijsWithaar/MooerManager](https://github.com/ThijsWithaar/MooerManager) controla o **GE200** via USB (VID `0483:5703`) usando USBPcap/Wireshark. Não funciona no GE100 clássico, mas serve de referência para o estilo de protocolo da Mooer (mensagens binárias curtas, leitura/escrita de preset).

## Checklist de segurança

- [ ] Dois dumps de flash idênticos antes de qualquer escrita
- [ ] Backup da EEPROM (se existir)
- [ ] Nenhum VCC do adaptador ligado com o pedal alimentado
- [ ] Nível lógico confirmado em 3,3 V
- [ ] Anotações de pinos e fotos salvas
- [ ] Ciente de que o pedal pode virar tijolo

## Decisão

| Situação | Próximo passo |
|---|---|
| Achou console UART com shell | Explorar comandos de leitura/escrita de preset |
| Achou SWD e leu a flash | Analisar firmware (strings, Ghidra) e layout de presets |
| Achou EEPROM externa | Diff de dumps para mapear o formato |
| Nada acessível sem remover CI | Reavaliar custo/benefício; o Preset Lab + Tone Scope já resolvem o uso diário |
