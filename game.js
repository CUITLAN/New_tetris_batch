'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

const COLORS = [
  null,
  '#4dd0e1', // I - cyan
  '#ffd54f', // O - yellow
  '#ba68c8', // T - purple
  '#81c784', // S - green
  '#e57373', // Z - red
  '#90caf9', // J - pale blue
  '#ffb74d', // L - orange
  '#9e9e9e', // N - tuerca (gris metálico)
];

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
  [[8,8,8],[8,0,8],[8,8,8]],                  // N (tuerca)
];

const LINE_SCORES = [0, 100, 300, 500, 800];

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayScore = document.getElementById('overlay-score');
const restartBtn = document.getElementById('restart-btn');
const pauseMenu = document.getElementById('pause-menu');
const pauseViews = {
  main: document.getElementById('pause-main'),
  controls: document.getElementById('pause-controls'),
  level: document.getElementById('pause-level'),
};
const startLevelSelect = document.getElementById('start-level');
const recordsSide = document.getElementById('records-side');
const recordsOverlay = document.getElementById('records-overlay');
const nameForm = document.getElementById('name-form');
const playerNameInput = document.getElementById('player-name');
const RECORDS_KEY = 'tetris-records';
const MAX_RECORDS = 5;
let records = loadRecords();
let combo = 0;        // locks consecutivos que limpian líneas
let maxCombo = 0;     // mejor combo de la partida actual
let pendingScore = false; // true si la puntuación final entra en el top y falta el nombre

const START_LEVEL_KEY = 'tetris-start-level';
const MAX_START_LEVEL = 15;
const INPUT_LOCK_MS = 300; // evita movimientos accidentales al cerrar el menú

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;
let startLevel = 1;
let inputLockUntil = 0;

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * 8) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = startLevel + Math.floor(lines / 10);
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
    updateHUD();
  }
  return cleared;
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  const cleared = clearLines();
  combo = cleared > 0 ? combo + 1 : 0;
  if (combo > maxCombo) maxCombo = combo;
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

// ---- Skins ----
const SKIN_KEY = 'tetris-skin';
let currentSkin = 'retro';

function roundRectPath(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

const PASTEL_COLORS = [null, '#a8e6cf', '#fff3b0', '#d4b8f0', '#b5ead7', '#ffb3c1', '#bde0fe', '#ffd6a5', '#cfcfd8'];
const NEON_COLORS = [null, '#00f5ff', '#fff200', '#d400ff', '#39ff14', '#ff2e63', '#2e8bff', '#ff9f1c', '#e0e0e0'];

const SKINS = {
  retro: {
    label: 'Retro',
    palette: COLORS,
    bg: null,      // usa --canvas-bg del CSS
    grid: null,    // usa --grid-line del CSS
    drawCell(c, x, y, ci, size) {
      const px = x * size + 1, py = y * size + 1, s = size - 2;
      c.fillStyle = this.palette[ci];
      c.fillRect(px, py, s, s);
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.fillRect(px, py, s, 4);
    },
  },
  neon: {
    label: 'Neon',
    palette: NEON_COLORS,
    bg: '#000000',
    grid: '#1a1a3a',
    drawCell(c, x, y, ci, size) {
      const px = x * size + 1, py = y * size + 1, s = size - 2;
      const col = this.palette[ci];
      c.shadowColor = col;
      c.shadowBlur = 12;
      c.fillStyle = col;
      c.fillRect(px, py, s, s);
      c.shadowBlur = 0;
      c.strokeStyle = 'rgba(255,255,255,0.7)';
      c.lineWidth = 1;
      c.strokeRect(px + 0.5, py + 0.5, s - 1, s - 1);
    },
  },
  pastel: {
    label: 'Pastel',
    palette: PASTEL_COLORS,
    bg: null,
    grid: null,
    drawCell(c, x, y, ci, size) {
      const px = x * size + 1, py = y * size + 1, s = size - 2;
      roundRectPath(c, px, py, s, s, 7);
      c.fillStyle = this.palette[ci];
      c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.12)';
      c.lineWidth = 1;
      c.stroke();
      roundRectPath(c, px + 4, py + 3, s - 8, 5, 2.5);
      c.fillStyle = 'rgba(255,255,255,0.5)';
      c.fill();
    },
  },
  pixel: {
    label: 'Pixel art',
    palette: COLORS,
    bg: null,
    grid: null,
    drawCell(c, x, y, ci, size) {
      const px = x * size + 1, py = y * size + 1, s = size - 2;
      const cell = s / 4;
      c.fillStyle = this.palette[ci];
      c.fillRect(px, py, s, s);
      // textura de píxeles en tablero de ajedrez
      c.fillStyle = 'rgba(255,255,255,0.15)';
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++)
          if ((i + j) % 2 === 0) c.fillRect(px + i * cell, py + j * cell, cell, cell);
      // bisel: luz arriba/izquierda, sombra abajo/derecha
      c.fillStyle = 'rgba(255,255,255,0.35)';
      c.fillRect(px, py, s, 2);
      c.fillRect(px, py, 2, s);
      c.fillStyle = 'rgba(0,0,0,0.35)';
      c.fillRect(px, py + s - 3, s, 3);
      c.fillRect(px + s - 3, py, 3, s);
    },
  },
};

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  context.globalAlpha = alpha ?? 1;
  SKINS[currentSkin].drawCell(context, x, y, colorIndex, size);
  context.globalAlpha = 1;
}

function redraw() {
  if (board && current) draw();
  if (next) drawNext();
}

function applySkin(name) {
  currentSkin = SKINS[name] ? name : 'retro';
  localStorage.setItem(SKIN_KEY, currentSkin);
  redraw();
}

function drawGrid() {
  ctx.strokeStyle = SKINS[currentSkin].grid || getComputedStyle(document.body).getPropertyValue('--grid-line').trim();
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const bg = SKINS[currentSkin].bg;
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, 0.2);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const bg = SKINS[currentSkin].bg;
  if (bg) {
    nextCtx.fillStyle = bg;
    nextCtx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);
  }
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  pauseMenu.classList.add('hidden');

  records.bestCombo = Math.max(records.bestCombo, maxCombo);
  records.maxLines = Math.max(records.maxLines, lines);
  pendingScore = score > 0 && qualifies(score);
  saveRecords();

  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;
  nameForm.classList.toggle('hidden', !pendingScore);
  if (pendingScore) {
    playerNameInput.value = '';
    playerNameInput.focus();
  }
  renderRecords(-1);
  overlay.classList.remove('hidden');
}

// ---- Récords locales ----
function loadRecords() {
  const empty = { top: [], bestCombo: 0, maxLines: 0 };
  try {
    const data = JSON.parse(localStorage.getItem(RECORDS_KEY));
    if (data && Array.isArray(data.top)) {
      return {
        top: data.top.slice(0, MAX_RECORDS),
        bestCombo: data.bestCombo || 0,
        maxLines: data.maxLines || 0,
      };
    }
  } catch (err) { /* JSON corrupto: empezar de cero */ }
  return empty;
}

function saveRecords() {
  localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
}

function qualifies(s) {
  return records.top.length < MAX_RECORDS || s > records.top[MAX_RECORDS - 1].score;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function renderRecords(highlightIdx = -1) {
  const rows = records.top.length
    ? records.top.map((r, i) =>
        `<li class="${i === highlightIdx ? 'hl' : ''}">` +
        `<span class="rec-name">${i + 1}. ${escapeHtml(r.name)}</span>` +
        `<span class="rec-score">${r.score.toLocaleString()}</span></li>`
      ).join('')
    : '<li class="empty">Sin récords</li>';
  const html =
    `<ol class="rec-list">${rows}</ol>` +
    `<div class="rec-stats">` +
    `<span>Mejor combo: <b>${records.bestCombo}</b></span>` +
    `<span>Líneas máx.: <b>${records.maxLines}</b></span>` +
    `</div>`;
  recordsSide.innerHTML = html;
  recordsOverlay.innerHTML = html;
}

nameForm.addEventListener('submit', e => {
  e.preventDefault();
  if (!pendingScore) return;
  const entry = { name: playerNameInput.value.trim().slice(0, 12) || 'Jugador', score };
  records.top.push(entry);
  records.top.sort((a, b) => b.score - a.score);
  records.top = records.top.slice(0, MAX_RECORDS);
  const idx = records.top.indexOf(entry);
  pendingScore = false;
  nameForm.classList.add('hidden');
  saveRecords();
  renderRecords(idx);
});

document.getElementById('reset-records').addEventListener('click', () => {
  if (!confirm('¿Borrar todos los récords?')) return;
  records = { top: [], bestCombo: 0, maxLines: 0 };
  saveRecords();
  renderRecords(-1);
});

function showPauseView(name) {
  for (const key of Object.keys(pauseViews))
    pauseViews[key].classList.toggle('hidden', key !== name);
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
    pauseMenu.classList.add('hidden');
    inputLockUntil = performance.now() + INPUT_LOCK_MS;
    lastTime = performance.now();
    loop(lastTime);
  } else {
    cancelAnimationFrame(animId);
    showPauseView('main');
    pauseMenu.classList.remove('hidden');
  }
}

function loop(ts) {
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  if (gameOver) return;
  draw();
  animId = requestAnimationFrame(loop);
}

function init() {
  board = createBoard();
  score = 0;
  lines = 0;
  level = startLevel;
  paused = false;
  gameOver = false;
  dropInterval = Math.max(100, 1000 - (level - 1) * 90);
  dropAccum = 0;
  lastTime = performance.now();
  next = randomPiece();
  spawn();
  updateHUD();
  overlay.classList.add('hidden');
  pauseMenu.classList.add('hidden');
  combo = 0;
  maxCombo = 0;
  pendingScore = false;
  nameForm.classList.add('hidden');
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  if (e.code === 'KeyP') { togglePause(); return; }
  if (e.code === 'Escape') {
    // Dentro de un submenú, Escape vuelve al menú principal de pausa
    if (paused && pauseViews.main.classList.contains('hidden')) showPauseView('main');
    else togglePause();
    return;
  }
  // Con el menú abierto o justo tras cerrarlo, no se procesan teclas de juego
  if (paused || gameOver || performance.now() < inputLockUntil) return;
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

restartBtn.addEventListener('click', init);

// ---- Menú de pausa ----
document.getElementById('pause-resume').addEventListener('click', togglePause);
document.getElementById('pause-restart').addEventListener('click', init);
document.getElementById('pause-controls-btn').addEventListener('click', () => showPauseView('controls'));
document.getElementById('pause-level-btn').addEventListener('click', () => showPauseView('level'));
document.querySelectorAll('[data-back]').forEach(btn =>
  btn.addEventListener('click', () => showPauseView('main')));

function loadStartLevel() {
  const saved = parseInt(localStorage.getItem(START_LEVEL_KEY), 10);
  startLevel = saved >= 1 && saved <= MAX_START_LEVEL ? saved : 1;
}

for (let lv = 1; lv <= MAX_START_LEVEL; lv++) {
  const opt = document.createElement('option');
  opt.value = lv;
  opt.textContent = lv;
  startLevelSelect.appendChild(opt);
}
loadStartLevel();
startLevelSelect.value = startLevel;
startLevelSelect.addEventListener('change', () => {
  startLevel = parseInt(startLevelSelect.value, 10);
  localStorage.setItem(START_LEVEL_KEY, startLevel);
});

const themeToggle = document.getElementById('theme-toggle');
const toggleIcon = themeToggle.querySelector('.toggle-icon');
const toggleLabel = themeToggle.querySelector('.toggle-label');

function applyTheme(isLight) {
  if (isLight) {
    document.body.classList.add('light-mode');
    toggleIcon.textContent = '☀';
    toggleLabel.textContent = 'DARK';
  } else {
    document.body.classList.remove('light-mode');
    toggleIcon.textContent = '☾';
    toggleLabel.textContent = 'LIGHT';
  }
}

const savedTheme = localStorage.getItem('tetris-theme');
applyTheme(savedTheme === 'light');

themeToggle.addEventListener('click', () => {
  const isLight = !document.body.classList.contains('light-mode');
  applyTheme(isLight);
  localStorage.setItem('tetris-theme', isLight ? 'light' : 'dark');
});

// ---- Selector de skin ----
const skinSelect = document.getElementById('skin-select');
for (const key of Object.keys(SKINS)) {
  const opt = document.createElement('option');
  opt.value = key;
  opt.textContent = SKINS[key].label;
  skinSelect.appendChild(opt);
}
currentSkin = SKINS[localStorage.getItem(SKIN_KEY)] ? localStorage.getItem(SKIN_KEY) : 'retro';
skinSelect.value = currentSkin;
skinSelect.addEventListener('change', () => applySkin(skinSelect.value));

renderRecords(-1);
init();
