#!/usr/bin/env node
'use strict';

// Botão de áudio: redondo e com ícones desenhados (o caractere de pausa vira emoji no iPhone).
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const player = read('assets/js/components/chat-audio-player.js');
const css = read('assets/css/pages/chat-audio-draft-contract.css');

assert(!/[▶⏸]/.test(player), 'sem caracteres que viram emoji');
assert(player.includes('audio.paused ? PLAY_ICON : PAUSE_ICON'), 'o ícone acompanha tocar e pausar');
assert(player.includes("'Pausar áudio'"), 'o leitor de tela sabe quando é pausar');
assert(css.includes('border-radius: 50%') && css.includes('min-height: var(--k-touch)'), 'botão redondo');
assert(!css.includes('!important'), 'sem !important');

console.log('ok: botão de áudio');
