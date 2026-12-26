/**
 * trae-character-preview.js — 像素角色模块的独立试炼场
 *
 * 只做表现与输入演示，不承载正式玩法：
 * - 角色是 40×40 像素网格：头部 + 两侧手臂，不画躯干 / 腿；run 用前倾 + 摆臂 + 颠动表现位移
 * - 键盘：A/D 或 ←/→ 奔跑，空格/↑ 跳跃，1/2/3 换角色，Q 受击，E 欢呼，R 待机
 * - 触屏：舞台 ◀ ▶ 按住奔跑、跳按钮起跳，面板按钮直接点按
 * - 自动读取 TraeCharacter 的 skin / action 状态同步 HUD 与自检
 */
import {
  CHARACTER_ACTIONS,
  PIXEL_GRID,
  SKIN_COLOR_KEYS,
  SKIN_IDS,
  TRAE_SKINS,
  TraeCharacter,
  drawTraeCharacter,
} from "../src/trae-character.js";

const W = 960;
const H = 600;
const BASE_Y = 530;
const PIXEL_SIZE = 10; // 每个逻辑像素放大到 10px（最近邻）
const HEAD_CENTER_OFFSET = (PIXEL_GRID - 21) * PIXEL_SIZE; // 头部中心距脚底基线
const GRAVITY = 1700;
const JUMP_V = 560;
const DROP_HEIGHT = 108;
const MOVE_SPEED = 255;
const MIN_X = 220;
const MAX_X = 740;
const MAX_PARTICLES = 180;
const TAU = Math.PI * 2;

const ACTION_META = Object.freeze({
  idle: { en: "IDLE", zh: "待机" },
  run: { en: "RUN", zh: "奔跑" },
  jump: { en: "JUMP", zh: "跳跃" },
  fall: { en: "FALL", zh: "下落" },
  hit: { en: "HIT", zh: "受击" },
  cheer: { en: "CHEER", zh: "欢呼" },
});

const PARTICLE_COLORS = ["#ffd166", "#ff8f6b", "#6ee7f9", "#a7f36b", "#fff5d6", "#c6adff"];
const LEAF_COLORS = ["#8bd46a", "#b9e86f", "#6fc26a", "#a8df7c"];

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const canvas = $("character-stage");
const ctx = canvas.getContext("2d");
const stageCard = $("stage-card");
const jumpButton = $("btn-jump");
const skinButtons = Array.from(document.querySelectorAll(".skin-card"));
const actionButtons = Array.from(document.querySelectorAll(".action-btn"));

const ui = {
  statusPill: $("status-pill"),
  statusText: $("status-text"),
  stageSkinName: $("stage-skin-name"),
  stageSkinRole: $("stage-skin-role"),
  stageActionEn: $("stage-action-en"),
  stageActionZh: $("stage-action-zh"),
  liveAction: $("live-action"),
  liveFacing: $("live-facing"),
  liveFps: $("live-fps"),
  checkSkins: $("check-skins"),
  checkActions: $("check-actions"),
  checkGrid: $("check-grid"),
  checkNote: $("check-note"),
};

// ---------------------------------------------------------------------------
// 状态
// ---------------------------------------------------------------------------

const character = new TraeCharacter({ skin: "hero", action: "idle" });
const state = {
  skinId: "hero",
  x: 480,
  h: 0,
  vy: 0,
  airborne: false,
  autoRun: false,
  autoDir: 1,
  shake: 0,
  flash: 0,
  dustTimer: 0,
  time: 0,
};
const input = { keys: new Set(), touchDir: 0 };
const particles = [];
const motes = createMotes();
const leaves = createLeaves();
const uiCache = { skinId: "", action: "", facing: "", fps: -1 };
let runtimeErrors = 0;
let paused = false;
let fpsAccum = 0;
let fpsFrames = 0;
let fpsValue = 60;

let dpr = 0;
let backdrop = null;

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function isUiTarget(target) {
  return target instanceof Element && Boolean(target.closest("button, a, input, select, textarea, [contenteditable]"));
}

function drawSpark(g, x, y, r, color, alpha = 1) {
  g.save();
  g.translate(x, y);
  g.globalAlpha *= alpha;
  g.fillStyle = color;
  g.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const radius = i % 2 === 0 ? r : r * 0.28;
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.fill();
  g.restore();
}

// ---------------------------------------------------------------------------
// 舞台背景（静态部分缓存到离屏画布）
// ---------------------------------------------------------------------------

function grassY(x) {
  const k = clamp((x - 480) / 420, -1, 1);
  return 528 + 11 * k * k + Math.sin(x * 0.026) * 1.1;
}

function drawRidge(g, baseY, amp, phase, color, alpha) {
  g.save();
  g.beginPath();
  g.moveTo(0, H);
  for (let x = 0; x <= W; x += 16) {
    const y = baseY + Math.sin(x * 0.0062 + phase) * amp + Math.sin(x * 0.015 + phase * 1.8) * amp * 0.38;
    g.lineTo(x, y);
  }
  g.lineTo(W, H);
  g.closePath();
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.fill();
  g.restore();
}

function drawCloud(g, cx, cy, s, alpha) {
  g.save();
  g.translate(cx, cy);
  g.scale(s, s);
  g.globalAlpha = alpha;
  g.fillStyle = "#ffffff";
  g.beginPath();
  for (const [x, y, r] of [
    [-48, 8, 26],
    [-20, -8, 36],
    [20, -2, 30],
    [52, 10, 22],
  ]) {
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, TAU);
  }
  g.rect(-68, 6, 138, 28);
  g.fill();
  g.globalAlpha = alpha * 0.35;
  g.fillStyle = "#b7e3f7";
  g.beginPath();
  g.ellipse(4, 26, 66, 10, 0, 0, TAU);
  g.fill();
  g.restore();
}

function drawGrassTuft(g, x, y, s) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.strokeStyle = "#3f9a54";
  g.lineWidth = 3;
  g.lineCap = "round";
  for (const [dx, h, lean] of [
    [-8, 11, -4],
    [0, 15, 1],
    [8, 10, 5],
  ]) {
    g.beginPath();
    g.moveTo(dx * 0.4, 0);
    g.quadraticCurveTo(dx + lean * 0.4, -h * 0.55, dx + lean, -h);
    g.stroke();
  }
  g.restore();
}

function drawFlower(g, x, y, color) {
  g.save();
  g.translate(x, y);
  g.strokeStyle = "#3f9a54";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 8);
  g.lineTo(0, 0);
  g.stroke();
  g.fillStyle = color;
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * TAU;
    g.beginPath();
    g.arc(Math.cos(a) * 3.2, -2 + Math.sin(a) * 3.2, 2.4, 0, TAU);
    g.fill();
  }
  g.fillStyle = "#ffb347";
  g.beginPath();
  g.arc(0, -2, 2, 0, TAU);
  g.fill();
  g.restore();
}

function drawPlateau(g) {
  // 岩石台地
  g.beginPath();
  g.moveTo(28, 600);
  g.lineTo(54, 566);
  g.quadraticCurveTo(86, 544, 134, grassY(134) + 7);
  for (let x = 150; x <= 830; x += 20) g.lineTo(x, grassY(x) + 7);
  g.quadraticCurveTo(870, 542, 906, 564);
  g.lineTo(934, 600);
  g.closePath();
  g.fillStyle = (() => {
    const rock = g.createLinearGradient(0, 520, 0, 600);
    rock.addColorStop(0, "#c9b798");
    rock.addColorStop(0.42, "#a8957f");
    rock.addColorStop(1, "#776b66");
    return rock;
  })();
  g.fill();

  // 岩面明暗与层理
  g.save();
  g.clip();
  g.fillStyle = "rgba(255,244,220,0.18)";
  g.beginPath();
  g.moveTo(90, 560);
  g.lineTo(220, 540);
  g.lineTo(250, 566);
  g.lineTo(160, 590);
  g.closePath();
  g.fill();
  g.beginPath();
  g.moveTo(700, 540);
  g.lineTo(860, 560);
  g.lineTo(820, 584);
  g.lineTo(690, 562);
  g.closePath();
  g.fill();

  g.fillStyle = "rgba(54,42,40,0.18)";
  g.beginPath();
  g.moveTo(270, 566);
  g.lineTo(430, 552);
  g.lineTo(470, 590);
  g.lineTo(300, 600);
  g.closePath();
  g.fill();
  g.beginPath();
  g.moveTo(560, 558);
  g.lineTo(700, 566);
  g.lineTo(680, 600);
  g.lineTo(560, 600);
  g.closePath();
  g.fill();

  g.strokeStyle = "rgba(66,52,46,0.22)";
  g.lineWidth = 2.4;
  g.beginPath();
  g.moveTo(60, 574);
  g.quadraticCurveTo(220, 560, 380, 574);
  g.quadraticCurveTo(550, 588, 720, 568);
  g.quadraticCurveTo(835, 558, 920, 574);
  g.stroke();
  g.strokeStyle = "rgba(255,245,225,0.18)";
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(84, 590);
  g.quadraticCurveTo(260, 576, 430, 588);
  g.stroke();

  g.fillStyle = "rgba(74,60,52,0.24)";
  g.beginPath();
  g.ellipse(176, 586, 13, 7, -0.2, 0, TAU);
  g.fill();
  g.beginPath();
  g.ellipse(760, 584, 16, 8, 0.2, 0, TAU);
  g.fill();
  g.restore();

  // 草皮
  g.beginPath();
  g.moveTo(74, grassY(74) + 2);
  for (let x = 74; x <= 886; x += 14) g.lineTo(x, grassY(x));
  for (let x = 886; x >= 74; x -= 28) g.lineTo(x, grassY(x) + 17 + Math.sin(x * 0.05) * 2.5);
  g.closePath();
  const grass = g.createLinearGradient(0, 520, 0, 560);
  grass.addColorStop(0, "#9be472");
  grass.addColorStop(0.45, "#6fc761");
  grass.addColorStop(1, "#4aa25b");
  g.fillStyle = grass;
  g.fill();

  // 草皮顶沿亮线
  g.strokeStyle = "rgba(223,250,168,0.65)";
  g.lineWidth = 3.2;
  g.lineCap = "round";
  g.beginPath();
  for (let x = 84; x <= 878; x += 14) {
    const y = grassY(x) + 1.5;
    if (x === 84) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();

  // 小草与野花（避开主角正中脚底）
  for (const tx of [118, 168, 302, 366, 610, 678, 812, 858]) {
    drawGrassTuft(g, tx, grassY(tx) + 1, 0.85 + (tx % 3) * 0.12);
  }
  for (const [fx, fy, color] of [
    [150, 542, "#fff7d6"],
    [330, 530, "#ffe28a"],
    [648, 531, "#fff7d6"],
    [786, 542, "#ffd9e8"],
    [222, 538, "#ffe28a"],
  ]) {
    drawFlower(g, fx, fy, color);
  }

  // 前景暗角草叶
  g.fillStyle = "rgba(32,84,66,0.55)";
  g.beginPath();
  g.moveTo(0, 600);
  g.lineTo(0, 564);
  g.quadraticCurveTo(36, 574, 58, 600);
  g.closePath();
  g.fill();
  g.beginPath();
  g.moveTo(960, 600);
  g.lineTo(960, 560);
  g.quadraticCurveTo(920, 574, 896, 600);
  g.closePath();
  g.fill();
}

function drawBackdrop(g) {
  // 天空
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#2ba4f0");
  sky.addColorStop(0.38, "#5cc8fb");
  sky.addColorStop(0.68, "#b6ebff");
  sky.addColorStop(1, "#f0fbff");
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);

  // 太阳与暖光
  const sunGlow = g.createRadialGradient(792, 92, 10, 792, 92, 250);
  sunGlow.addColorStop(0, "rgba(255,251,226,0.95)");
  sunGlow.addColorStop(0.2, "rgba(255,241,178,0.6)");
  sunGlow.addColorStop(0.55, "rgba(255,236,170,0.18)");
  sunGlow.addColorStop(1, "rgba(255,236,170,0)");
  g.fillStyle = sunGlow;
  g.fillRect(520, 0, 440, 380);
  g.fillStyle = "rgba(255,253,240,0.9)";
  g.beginPath();
  g.arc(792, 92, 36, 0, TAU);
  g.fill();

  // 左上角半调网点（呼应官方海报）
  g.fillStyle = "#ffffff";
  for (let row = 0; row < 10; row += 1) {
    for (let col = 0; col < 17; col += 1) {
      const x = 40 + col * 14 + (row % 2) * 7;
      const y = 34 + row * 14;
      g.globalAlpha = 0.26 * (1 - col / 17);
      g.beginPath();
      g.arc(x, y, 1.6, 0, TAU);
      g.fill();
    }
  }
  g.globalAlpha = 1;

  // 远山三层
  drawRidge(g, 396, 30, 0.4, "#5fa8de", 0.5);
  drawRidge(g, 442, 22, 2.1, "#6fc1dc", 0.46);
  drawRidge(g, 488, 14, 4.2, "#9bdfe4", 0.52);

  // 云朵
  drawCloud(g, 122, 102, 0.42, 0.42);
  drawCloud(g, 634, 74, 0.36, 0.5);
  drawCloud(g, 206, 300, 0.62, 0.34);
  drawCloud(g, 834, 278, 0.72, 0.42);
  drawCloud(g, 150, 468, 1.0, 0.62);
  drawCloud(g, 848, 456, 1.05, 0.58);
  drawCloud(g, 330, 486, 0.72, 0.34);
  drawCloud(g, 660, 480, 0.8, 0.36);

  // 地平线薄雾
  const haze = g.createLinearGradient(0, 430, 0, 540);
  haze.addColorStop(0, "rgba(255,255,255,0)");
  haze.addColorStop(0.72, "rgba(255,255,255,0.3)");
  haze.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = haze;
  g.fillRect(0, 430, W, 110);

  // 角色身后的柔光
  const halo = g.createRadialGradient(480, 318, 30, 480, 318, 310);
  halo.addColorStop(0, "rgba(255,255,255,0.25)");
  halo.addColorStop(0.55, "rgba(255,255,255,0.08)");
  halo.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = halo;
  g.fillRect(140, 20, 680, 540);

  drawPlateau(g);
}

function buildBackdrop(ratio) {
  const off = document.createElement("canvas");
  off.width = Math.round(W * ratio);
  off.height = Math.round(H * ratio);
  const g = off.getContext("2d");
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  drawBackdrop(g);
  return off;
}

function setupCanvas() {
  const next = Math.min(window.devicePixelRatio || 1, 2);
  if (next === dpr && backdrop) return false;
  dpr = next;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  backdrop = buildBackdrop(dpr);
  return true;
}

// ---------------------------------------------------------------------------
// 环境动效：光点与飘叶
// ---------------------------------------------------------------------------

function createMotes() {
  return Array.from({ length: 16 }, (_, i) => ({
    x: (i * 173 + 67) % W,
    y: 70 + ((i * 97) % 340),
    r: 1.4 + (i % 4) * 0.7,
    speed: 5 + (i % 5) * 2.4,
    phase: i * 0.9,
    alpha: 0.18 + (i % 3) * 0.09,
  }));
}

function createLeaves() {
  return [
    { x: 140, y: 120, size: 9, speed: 19, rot: 0.3, spin: 0.7, drift: 16, phase: 0.2 },
    { x: 820, y: 200, size: 7, speed: 15, rot: 1.1, spin: -0.5, drift: 22, phase: 1.7 },
    { x: 300, y: 70, size: 6, speed: 13, rot: 2.1, spin: 0.6, drift: 14, phase: 3.1 },
    { x: 700, y: 330, size: 8, speed: 17, rot: 0.8, spin: -0.65, drift: 18, phase: 4.4 },
  ];
}

function updateAmbient(dt) {
  for (const m of motes) {
    m.y -= m.speed * dt;
    m.x += Math.sin(state.time * 0.6 + m.phase) * 6 * dt;
    if (m.y < 36) m.y = 500;
    if (m.x < 20) m.x = W - 20;
    if (m.x > W - 20) m.x = 20;
  }
  for (const l of leaves) {
    l.x -= l.speed * dt;
    l.y += Math.sin(state.time * 0.9 + l.phase) * l.drift * dt;
    l.rot += l.spin * dt;
    if (l.x < -30) {
      l.x = W + 30;
      l.y = 80 + ((l.phase * 57) % 300);
    }
  }
}

function drawLeaf(g, x, y, size, rot, color) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.globalAlpha = 0.84;
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(-size, 0);
  g.quadraticCurveTo(0, -size * 0.78, size, 0);
  g.quadraticCurveTo(0, size * 0.78, -size, 0);
  g.fill();
  g.globalAlpha = 0.35;
  g.strokeStyle = "#225a38";
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(-size * 0.8, 0);
  g.lineTo(size * 0.8, 0);
  g.stroke();
  g.restore();
}

function drawAmbient(g) {
  for (let i = 0; i < motes.length; i += 1) {
    const m = motes[i];
    const alpha = m.alpha * (0.7 + 0.3 * Math.sin(state.time * 1.4 + m.phase));
    if (i % 4 === 0) {
      drawSpark(g, m.x, m.y, m.r * 2.4, "#ffffff", alpha * 2.6);
    } else {
      g.save();
      g.globalAlpha = alpha;
      g.fillStyle = "#ffffff";
      g.beginPath();
      g.arc(m.x, m.y, m.r, 0, TAU);
      g.fill();
      g.restore();
    }
  }
  for (let i = 0; i < leaves.length; i += 1) {
    const l = leaves[i];
    drawLeaf(g, l.x, l.y, l.size, l.rot, LEAF_COLORS[i % LEAF_COLORS.length]);
  }
}

// ---------------------------------------------------------------------------
// 粒子：扬尘 / 落地环 / 受击星屑 / 欢呼彩纸
// ---------------------------------------------------------------------------

function pushParticle(p) {
  if (particles.length >= MAX_PARTICLES) particles.shift();
  particles.push(p);
}

function spawnDust(x, y, dir, count = 1, power = 1) {
  for (let i = 0; i < count; i += 1) {
    pushParticle({
      type: "dust",
      x: x + (Math.random() - 0.5) * 18,
      y: y + (Math.random() - 0.5) * 6,
      vx: dir * (18 + Math.random() * 88) * power + (Math.random() - 0.5) * 22,
      vy: -(10 + Math.random() * 44) * power,
      gravity: -18,
      drag: 2.4,
      life: 0.32 + Math.random() * 0.28,
      maxLife: 0.6,
      size: 3.6 + Math.random() * 4.4,
      grow: 12,
      color: "#fff8ec",
    });
  }
}

function spawnRing(x, y, color, size, life, grow, width = 4.5) {
  pushParticle({ type: "ring", x, y, vx: 0, vy: 0, life, maxLife: life, size, grow, width, color });
}

function spawnSparks(x, y, count, colors, speedMin = 80, speedMax = 300) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * TAU;
    const speed = speedMin + Math.random() * (speedMax - speedMin);
    pushParticle({
      type: "spark",
      x: x + Math.cos(angle) * Math.random() * 18,
      y: y + Math.sin(angle) * Math.random() * 18,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 24,
      gravity: 150,
      drag: 1.6,
      life: 0.42 + Math.random() * 0.35,
      maxLife: 0.78,
      size: 4.5 + Math.random() * 5.5,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: 0,
      vr: (Math.random() - 0.5) * 6,
    });
  }
}

function spawnTakeoffFx() {
  const accent = TRAE_SKINS[state.skinId].accent;
  spawnDust(state.x - character.facing * 62, BASE_Y + 2, -character.facing, 6, 1.15);
  spawnDust(state.x + character.facing * 62, BASE_Y + 2, character.facing, 3, 0.7);
  spawnRing(state.x, BASE_Y, accent, 34, 0.3, 92, 4.5);
}

function spawnLandFx() {
  const accent = TRAE_SKINS[state.skinId].accent;
  spawnDust(state.x - 66, BASE_Y + 2, -1, 5, 1.1);
  spawnDust(state.x + 66, BASE_Y + 2, 1, 5, 1.1);
  spawnRing(state.x, BASE_Y, accent, 32, 0.34, 108, 4.5);
  state.shake = Math.max(state.shake, 0.08);
}

function spawnHitFx() {
  const cx = state.x;
  const cy = BASE_Y - state.h - HEAD_CENTER_OFFSET;
  spawnRing(cx, cy, "#ff6b5a", 52, 0.38, 140, 6);
  spawnSparks(cx, cy, 18, ["#ffd166", "#ff6b5a", "#fff5e0"], 140, 470);
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * TAU + Math.random() * 0.5;
    const speed = 150 + Math.random() * 140;
    pushParticle({
      type: "shard",
      x: cx,
      y: cy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 30,
      gravity: 320,
      drag: 0.8,
      life: 0.5 + Math.random() * 0.2,
      maxLife: 0.7,
      size: 10 + Math.random() * 6,
      color: i % 2 === 0 ? "#ff6b5a" : "#ffd166",
      rot: Math.random() * TAU,
      vr: (Math.random() - 0.5) * 10,
    });
  }
}

function spawnCheerFx() {
  const cx = state.x;
  const cy = BASE_Y - state.h - HEAD_CENTER_OFFSET;
  spawnRing(cx, cy, "#ffd166", 58, 0.5, 150, 5);
  spawnSparks(cx, cy + 20, 16, ["#ffd166", "#fff7d6", "#6ee7f9"], 90, 300);
  for (let i = 0; i < 40; i += 1) {
    const life = 1.7 + Math.random() * 0.8;
    pushParticle({
      type: "confetti",
      x: cx + (Math.random() - 0.5) * 430,
      y: 56 + Math.random() * 140,
      vx: (Math.random() - 0.5) * 80,
      vy: 20 + Math.random() * 95,
      gravity: 180,
      drag: 0.55,
      life,
      maxLife: life,
      size: 6 + Math.random() * 7,
      color: PARTICLE_COLORS[i % PARTICLE_COLORS.length],
      rot: Math.random() * TAU,
      vr: (Math.random() - 0.5) * 10,
      sway: 18 + Math.random() * 28,
      phase: Math.random() * TAU,
      star: i % 5 === 0,
    });
  }
}

function spawnSwapFx(accent) {
  const cx = state.x;
  const cy = BASE_Y - state.h - 130;
  spawnRing(cx, cy, accent, 56, 0.42, 125, 4);
  spawnRing(cx, cy, "#ffffff", 30, 0.3, 88, 2.5);
  spawnSparks(cx, cy, 12, [accent, "#fff7d6"], 70, 250);
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    if (p.type === "ring") continue;
    if (p.gravity) p.vy += p.gravity * dt;
    if (p.drag) {
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      if (p.type !== "confetti") p.vy *= k;
    }
    const sway = p.sway ? Math.sin(state.time * 3.2 + p.phase) * p.sway : 0;
    p.x += (p.vx + sway) * dt;
    p.y += p.vy * dt;
    if (p.vr) p.rot = (p.rot ?? 0) + p.vr * dt;
  }
}

function drawParticles(g, layer) {
  for (const p of particles) {
    const isBack = p.type === "dust" || p.type === "ring";
    if ((layer === "back") !== isBack) continue;
    const t = clamp(p.life / p.maxLife, 0, 1);

    if (p.type === "dust") {
      g.save();
      g.globalAlpha = t * 0.58;
      g.fillStyle = p.color;
      g.beginPath();
      g.arc(p.x, p.y, p.size + (1 - t) * p.grow, 0, TAU);
      g.fill();
      g.restore();
    } else if (p.type === "ring") {
      const q = 1 - t;
      g.save();
      g.globalAlpha = t * 0.75;
      g.strokeStyle = p.color;
      g.lineWidth = (p.width ?? 4) * (0.4 + 0.6 * t);
      g.beginPath();
      g.arc(p.x, p.y, p.size + q * p.grow, 0, TAU);
      g.stroke();
      g.restore();
    } else if (p.type === "spark") {
      const scale = 0.45 + 0.55 * Math.min(1, t * 1.7);
      const alpha = Math.min(1, t * 1.9);
      drawSpark(g, p.x, p.y, p.size * scale, p.color, alpha);
      drawSpark(g, p.x, p.y, p.size * scale * 0.45, "#ffffff", alpha * 0.9);
    } else if (p.type === "shard") {
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot ?? 0);
      g.globalAlpha = Math.min(1, t * 2);
      g.fillStyle = p.color;
      g.beginPath();
      g.moveTo(0, -p.size);
      g.lineTo(p.size * 0.62, 0);
      g.lineTo(0, p.size);
      g.lineTo(-p.size * 0.62, 0);
      g.closePath();
      g.fill();
      g.restore();
    } else if (p.type === "confetti") {
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot ?? 0);
      g.globalAlpha = Math.min(1, t * 2.4);
      if (p.star) {
        drawSpark(g, 0, 0, p.size * 0.95, p.color, 1);
      } else {
        g.fillStyle = p.color;
        g.fillRect(-p.size / 2, -p.size * 0.32, p.size, p.size * 0.64);
      }
      g.restore();
    }
  }
}

// ---------------------------------------------------------------------------
// 交互动作
// ---------------------------------------------------------------------------

function triggerJump() {
  if (character.locked || state.airborne) return;
  state.autoRun = false;
  state.airborne = true;
  state.h = 0;
  state.vy = JUMP_V;
  spawnTakeoffFx();
}

function triggerFall() {
  if (character.locked) return;
  state.autoRun = false;
  if (!state.airborne) {
    state.airborne = true;
    state.h = DROP_HEIGHT;
    state.vy = -20;
    spawnRing(state.x, BASE_Y, TRAE_SKINS[state.skinId].accent, 58, 0.32, 70, 3.5);
  } else {
    state.vy = Math.min(state.vy, -280);
  }
}

function groundCharacter() {
  if (!state.airborne) return;
  state.airborne = false;
  state.h = 0;
  state.vy = 0;
  spawnLandFx();
}

function triggerHit() {
  state.autoRun = false;
  groundCharacter();
  character.play("hit");
  state.shake = 0.34;
  state.flash = 1;
  spawnHitFx();
}

function triggerCheer() {
  state.autoRun = false;
  groundCharacter();
  character.play("cheer");
  state.shake = 0.08;
  spawnCheerFx();
}

function triggerAction(action) {
  if (action === "idle") {
    state.autoRun = false;
    character.setAction("idle");
  } else if (action === "run") {
    if (state.autoRun && !character.locked) {
      state.autoRun = false;
      if (!state.airborne) character.setAction("idle");
    } else {
      state.autoRun = true;
      state.autoDir = character.facing || 1;
    }
  } else if (action === "jump") {
    triggerJump();
  } else if (action === "fall") {
    triggerFall();
  } else if (action === "hit") {
    triggerHit();
  } else if (action === "cheer") {
    triggerCheer();
  }
  syncUi();
}

function selectSkin(id, { silent = false } = {}) {
  const skin = TRAE_SKINS[id];
  if (!skin) return;
  state.skinId = id;
  character.setSkin(id);
  stageCard.style.setProperty("--accent", skin.accent);
  if (!silent) spawnSwapFx(skin.accent);
  syncUi();
}

function keyDirection() {
  let dir = 0;
  if (input.keys.has("ArrowLeft") || input.keys.has("KeyA")) dir -= 1;
  if (input.keys.has("ArrowRight") || input.keys.has("KeyD")) dir += 1;
  return Math.sign(dir);
}

// ---------------------------------------------------------------------------
// 更新与渲染
// ---------------------------------------------------------------------------

function update(dt) {
  state.time += dt;
  state.shake = Math.max(0, state.shake - dt);
  state.flash = Math.max(0, state.flash - dt * 2.8);

  const locked = character.locked;
  const keyDir = keyDirection();
  let dir = 0;
  if (!locked) {
    dir = input.touchDir || keyDir || (state.autoRun ? state.autoDir : 0);
  }

  if (state.airborne) {
    state.vy -= GRAVITY * dt;
    state.h += state.vy * dt;
    if (state.h <= 0 && state.vy < 0) {
      state.h = 0;
      state.vy = 0;
      state.airborne = false;
      spawnLandFx();
    }
  }

  if (dir !== 0) {
    let nextX = state.x + dir * MOVE_SPEED * dt;
    if (nextX <= MIN_X) {
      nextX = MIN_X;
      if (state.autoRun && !input.touchDir && !keyDir) state.autoDir = 1;
    } else if (nextX >= MAX_X) {
      nextX = MAX_X;
      if (state.autoRun && !input.touchDir && !keyDir) state.autoDir = -1;
    }
    state.x = nextX;
  }

  if (locked) {
    character.setMotion({ vx: 0, vy: 0, grounded: true });
  } else {
    character.setMotion({
      vx: dir * 120,
      vy: state.airborne ? -state.vy : 0,
      grounded: !state.airborne,
    });
  }
  character.update(dt);

  if (character.action === "run" && !state.airborne) {
    state.dustTimer -= dt;
    if (state.dustTimer <= 0) {
      state.dustTimer = 0.075;
      spawnDust(state.x - character.facing * 74, BASE_Y + 2, -character.facing, 1, 0.8);
    }
  } else {
    state.dustTimer = 0;
  }

  updateParticles(dt);
  updateAmbient(dt);
  syncUi();
}

/** 3 行像素投影：跟像素角色同一套块面语言，跳跃时随高度收窄变淡 */
function drawStageShadow(g, x, y, scaleK, alpha) {
  const bars = [
    [26, 0],
    [20, 7],
    [13, 14],
  ];
  g.save();
  g.globalAlpha = clamp(alpha, 0, 1) * 0.3;
  g.fillStyle = "#16283f";
  for (const [width, offset] of bars) {
    const w = Math.round(width * PIXEL_SIZE * scaleK);
    const h = Math.max(2, Math.round(PIXEL_SIZE * 0.8 * scaleK));
    g.fillRect(Math.round(x - w / 2), Math.round(y + offset * scaleK), w, h);
  }
  g.restore();
}

function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const shakeNorm = state.shake > 0 ? Math.min(1, state.shake / 0.34) : 0;
  const ox = shakeNorm ? (Math.random() - 0.5) * 2 * shakeNorm * 8 : 0;
  const oy = shakeNorm ? (Math.random() - 0.5) * 2 * shakeNorm * 6 : 0;

  ctx.save();
  ctx.translate(ox, oy);
  if (backdrop) ctx.drawImage(backdrop, 0, 0, W, H);
  drawAmbient(ctx);

  const shadowK = clamp(1 - state.h / 155, 0.4, 1);
  drawStageShadow(ctx, state.x, BASE_Y + 4, 0.62 + 0.38 * shadowK, shadowK);

  drawParticles(ctx, "back");
  character.draw(ctx, state.x, BASE_Y - state.h, { scale: PIXEL_SIZE, shadow: false });
  drawParticles(ctx, "front");
  ctx.restore();

  if (state.flash > 0) {
    const a = Math.min(1, state.flash) * 0.24;
    const flash = ctx.createRadialGradient(W / 2, H / 2, 160, W / 2, H / 2, 640);
    flash.addColorStop(0, "rgba(255,110,90,0)");
    flash.addColorStop(0.62, `rgba(255,110,90,${(a * 0.3).toFixed(3)})`);
    flash.addColorStop(1, `rgba(255,90,70,${a.toFixed(3)})`);
    ctx.fillStyle = flash;
    ctx.fillRect(0, 0, W, H);
  }
}

// ---------------------------------------------------------------------------
// HUD 与自检
// ---------------------------------------------------------------------------

function syncUi() {
  const skin = TRAE_SKINS[state.skinId];
  if (uiCache.skinId !== state.skinId) {
    uiCache.skinId = state.skinId;
    ui.stageSkinName.textContent = skin.name;
    ui.stageSkinRole.textContent = `${skin.role} · ${skin.tagline}`;
    for (const btn of skinButtons) {
      const active = btn.dataset.skin === state.skinId;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
  }

  const action = character.action;
  if (uiCache.action !== action) {
    uiCache.action = action;
    const meta = ACTION_META[action] ?? ACTION_META.idle;
    ui.stageActionEn.textContent = meta.en;
    ui.stageActionZh.textContent = meta.zh;
    ui.liveAction.textContent = action;
    for (const btn of actionButtons) {
      const active = btn.dataset.action === action;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
  }

  const face = character.facing > 0 ? "→" : "←";
  if (uiCache.facing !== face) {
    uiCache.facing = face;
    ui.liveFacing.textContent = face;
  }
}

function countValidSkins() {
  return SKIN_IDS.filter((id) => {
    const skin = TRAE_SKINS[id];
    if (!skin || !skin.palette) return false;
    const keysOk = SKIN_COLOR_KEYS.every((key) => /^#[0-9a-f]{6}$/i.test(skin.palette[key] ?? ""));
    const distinct = new Set(SKIN_COLOR_KEYS.map((key) => (skin.palette[key] ?? "").toLowerCase())).size;
    return keysOk && distinct >= 4 && distinct <= 6;
  }).length;
}

function runSelfCheck() {
  const skinsOk = countValidSkins() === SKIN_IDS.length;
  const actionsOk =
    CHARACTER_ACTIONS.length === 6 && ["idle", "run", "jump", "fall", "hit", "cheer"].every((a) => CHARACTER_ACTIONS.includes(a));
  const gridOk = PIXEL_GRID === 40 && SKIN_COLOR_KEYS.length === 6;
  const domOk = Boolean(canvas && ctx && skinButtons.length === 3 && actionButtons.length === 6 && ui.checkGrid);
  return {
    ok: skinsOk && actionsOk && gridOk && domOk && runtimeErrors === 0,
    skinsOk,
    actionsOk,
    gridOk,
    domOk,
    grid: PIXEL_GRID,
    runtimeErrors,
  };
}

function refreshSelfCheckUi() {
  ui.checkSkins.textContent = `${countValidSkins()} / ${SKIN_IDS.length}`;
  ui.checkActions.textContent = `${CHARACTER_ACTIONS.length} / 6`;
  ui.checkGrid.textContent = `${PIXEL_GRID} × ${PIXEL_GRID}`;
  const checks = runSelfCheck();
  ui.checkNote.textContent = checks.ok ? "全部通过" : "存在异常";
  ui.statusPill.classList.toggle("pill-ok", checks.ok);
  ui.statusPill.classList.toggle("pill-err", !checks.ok);
  ui.statusText.textContent = checks.ok ? "模块自检通过" : "自检未通过";
}

function reportRuntimeError() {
  runtimeErrors += 1;
  refreshSelfCheckUi();
}

function drawThumbnails() {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  for (const thumb of document.querySelectorAll(".skin-thumb")) {
    const skin = TRAE_SKINS[thumb.dataset.thumb];
    if (!skin) continue;
    const w = 62;
    const h = 66;
    thumb.width = Math.round(w * ratio);
    thumb.height = Math.round(h * ratio);
    const g = thumb.getContext("2d");
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    // 1.5 逻辑像素 → DPR2 下正好 3 设备像素/格，缩略图保持锐利像素块
    drawTraeCharacter(g, {
      skin,
      action: "idle",
      time: 0.6,
      actionTime: 0.6,
      x: 31,
      y: 61,
      scale: 1.5,
      facing: 1,
      shadow: true,
      shadowScale: 1,
      shadowAlpha: 0.9,
    });
  }
}

// ---------------------------------------------------------------------------
// 输入绑定
// ---------------------------------------------------------------------------

window.addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const { code } = event;
  const onControl = isUiTarget(event.target);

  // 焦点在按钮 / 链接上时，空格保留原生激活行为
  if (code === "Space" && onControl) return;
  if (code === "Space" || code === "ArrowUp") {
    event.preventDefault();
    if (!event.repeat) triggerJump();
    return;
  }
  if (code === "KeyA" || code === "ArrowLeft" || code === "KeyD" || code === "ArrowRight") {
    event.preventDefault();
    input.keys.add(code);
    state.autoRun = false;
    return;
  }
  if (event.repeat) return;

  if (code === "KeyQ") {
    event.preventDefault();
    triggerAction("hit");
  } else if (code === "KeyE") {
    event.preventDefault();
    triggerAction("cheer");
  } else if (code === "KeyR") {
    event.preventDefault();
    triggerAction("idle");
  } else if (code === "Digit1" || code === "Digit2" || code === "Digit3") {
    event.preventDefault();
    selectSkin(SKIN_IDS[Number(code.slice(-1)) - 1]);
  }
});

window.addEventListener("keyup", (event) => {
  input.keys.delete(event.code);
});

window.addEventListener("blur", () => {
  input.keys.clear();
  input.touchDir = 0;
  for (const el of document.querySelectorAll(".is-held")) el.classList.remove("is-held");
});

for (const btn of skinButtons) {
  btn.addEventListener("click", (event) => {
    selectSkin(btn.dataset.skin);
    if (event.detail > 0) canvas.focus({ preventScroll: true });
  });
}

for (const btn of actionButtons) {
  btn.addEventListener("click", (event) => {
    triggerAction(btn.dataset.action);
    if (event.detail > 0) canvas.focus({ preventScroll: true });
  });
}

canvas.addEventListener("pointerdown", () => {
  canvas.focus({ preventScroll: true });
});

function bindHold(button, dir) {
  let keyHeld = false;
  const start = () => {
    state.autoRun = false;
    input.touchDir = dir;
    button.classList.add("is-held");
  };
  const stop = () => {
    if (input.touchDir === dir) input.touchDir = 0;
    keyHeld = false;
    button.classList.remove("is-held");
  };

  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    try {
      button.setPointerCapture(event.pointerId);
    } catch {
      // 某些浏览器在合成事件下不支持 capture，不影响按住逻辑
    }
    start();
  });
  button.addEventListener("pointerup", stop);
  button.addEventListener("pointercancel", stop);
  button.addEventListener("lostpointercapture", stop);
  button.addEventListener("keydown", (event) => {
    if ((event.code === "Space" || event.code === "Enter") && !event.repeat) {
      event.preventDefault();
      keyHeld = true;
      start();
    }
  });
  button.addEventListener("keyup", (event) => {
    if (event.code === "Space" || event.code === "Enter") {
      event.preventDefault();
      stop();
    }
  });
  button.addEventListener("blur", () => {
    if (keyHeld) stop();
  });
}

bindHold($("btn-left"), -1);
bindHold($("btn-right"), 1);

jumpButton.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  triggerJump();
});
jumpButton.addEventListener("click", (event) => {
  // 键盘（Enter / 空格）触发的 click 没有指针 detail，用于补齐键盘可达性
  if (event.detail === 0) triggerJump();
});

// ---------------------------------------------------------------------------
// 初始化与主循环
// ---------------------------------------------------------------------------

let last = performance.now();

function trackFps(raw) {
  fpsAccum += raw;
  fpsFrames += 1;
  if (fpsAccum >= 0.5) {
    fpsValue = Math.round(fpsFrames / fpsAccum);
    fpsAccum = 0;
    fpsFrames = 0;
    if (uiCache.fps !== fpsValue) {
      uiCache.fps = fpsValue;
      ui.liveFps.textContent = String(fpsValue);
    }
  }
}

function frame(now) {
  const raw = (now - last) / 1000;
  last = now;
  if (raw > 0 && raw < 0.25) trackFps(raw);
  const dt = paused ? 0 : clamp(raw, 0, 0.05);
  update(dt);
  render();
  requestAnimationFrame(frame);
}

setupCanvas();
drawThumbnails();
selectSkin("hero", { silent: true });
refreshSelfCheckUi();
syncUi();

window.addEventListener("resize", () => {
  if (setupCanvas()) drawThumbnails();
  refreshSelfCheckUi();
});
window.addEventListener("error", reportRuntimeError);
window.addEventListener("unhandledrejection", reportRuntimeError);

// 供本地验证 / 截图脚本读取与定帧的调试入口（页面 UI 不依赖它）
window.__characterPreview = Object.freeze({
  getState: () => ({
    skin: state.skinId,
    action: character.action,
    actionTime: Number(character.actionTime.toFixed(3)),
    facing: character.facing,
    x: Math.round(state.x),
    height: Math.round(state.h),
    airborne: state.airborne,
    autoRun: state.autoRun,
    locked: character.locked,
    paused,
    particles: particles.length,
    fps: fpsValue,
    runtimeErrors,
    selfCheck: runSelfCheck(),
  }),
  selectSkin: (id) => selectSkin(id),
  triggerAction: (action) => triggerAction(action),
  setPaused: (value) => {
    paused = Boolean(value);
    return paused;
  },
  runSelfCheck,
  character,
  skins: TRAE_SKINS,
  actions: CHARACTER_ACTIONS,
});

requestAnimationFrame(frame);
