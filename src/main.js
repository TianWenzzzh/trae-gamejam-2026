/**
 * main.js — 「搭把手 · 一起上山」主循环、状态机（ready → playing → over）与渲染
 *
 * 以已验证的手感原型（prototype/climb.js）为主干集成：
 *   - 保留抓握判定 / 拉上 / 滑回检查点 / 检查点 / 结算等核心逻辑与手感参数；
 *   - 关卡换为 960×2400 竖向三段山体（CP0 2300 → CP1 1660 → CP2 1104 → 山顶 500）；
 *   - 接入像素渲染底座：canvas 960×540 固定 backing store、整数倍放大（窄屏等比缩小）、
 *     image-rendering: pixelated、绘制坐标取整、输入坐标除以缩放比；
 *   - 新增：0.30s 抓握判定窗口、悬挂 0.8s → 拉上 0.35s、勋章 / 计分 / 星级、技能包、三人合影。
 *
 * P1 键盘控腿：←/→ 移动，空格跳（跳高 64px，够不到高崖）
 * P2 鼠标控手：瞄准岩点，进入 180px 臂长亮圈点击抓握（触屏：左半屏腿 / 右半屏手）
 */
import {
  ARM_LENGTH,
  LONG_ARM_LENGTH,
  clamp,
  lerp,
  mulberry32,
  formatTime,
  jumpVelocity,
  calcScore,
  calcStars,
  easeOutCubic,
  easeInOutCubic,
  computeHand,
  holdInReach,
  nearestHold,
  pickTargetHold,
  aabbOverlap,
} from "./core.js";
import { createInput } from "./input.js";
import { drawTrae, drawReachArm, drawFlagBearer, renderPhoto } from "./sprites.js";
import {
  WORLD_W,
  WORLD_H,
  PLAYER_HALF_W,
  PLAYER_HEIGHT,
  SHOULDER_Y,
  START,
  PLATFORMS,
  HOLDS,
  CHECKPOINTS,
  FINISH,
  MEDALS,
  PACKS,
} from "./level.js";

// --- 画布与物理常量 ---
const W = 960;
const H = 540;

const GRAVITY = 1600;
const RUN_SPEED = 250;
const RUN_ACCEL = 2600;
const AIR_ACCEL = 1700;
const GROUND_FRICTION = 2800;
const JUMP_HEIGHT = 64; // P1 跳高 64px：够不到高崖（rise 152–168）
const JUMP_V = jumpVelocity(JUMP_HEIGHT, GRAVITY);
const JUMP_CUT = 200; // 提前松开空格可以收矮跳
const COYOTE_TIME = 0.09;
const JUMP_BUFFER = 0.11;
const MAX_FALL_SPEED = 1150;
const SLOW_FALL_SPEED = 120; // 缓降：按住跳跃时的最大下落速度
const KILL_Y = WORLD_H + 20;
const PENALTY_SECONDS = 3;
const GRAB_WINDOW = 0.3; // P2 点击后 0.30s 抓握判定窗口
const HANG_DURATION = 0.8; // 抓住后悬挂 0.8s
const PULL_DURATION = 0.35; // 拉上 0.35s
const SLIDE_MIN = 0.45;
const SLIDE_MAX = 0.85;
const TOTAL_TIME = 90;
const DOUBLE_JUMP_USES = 3;
const MEDAL_RADIUS = 30;
const PACK_RADIUS = 36;
const BEST_KEY = "trae-gamejam-2026:best-climb";

const FONT_STACK = "'Noto Sans CJK SC', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif";

function font(size, weight = "bold") {
  return `${weight} ${size}px ${FONT_STACK}`;
}

// --- 关卡（来自 level.js，附加渲染 / 状态字段）---
const LEVEL = {
  start: START,
  platforms: PLATFORMS,
  holds: HOLDS,
  checkpoints: CHECKPOINTS,
  finish: FINISH,
  medals: MEDALS,
  packs: PACKS,
};

// --- DOM ---
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const stage = document.getElementById("stage");
const footer = document.querySelector(".footer");
const ui = {
  timer: document.getElementById("hud-timer"),
  medals: document.getElementById("hud-medals"),
  falls: document.getElementById("hud-falls"),
  skillDj: document.getElementById("skill-dj"),
  skillLa: document.getElementById("skill-la"),
  skillSf: document.getElementById("skill-sf"),
  stagePills: Array.from(document.querySelectorAll("#stage-pills .stage-pill")),
  overlay: document.getElementById("overlay"),
  eyebrow: document.getElementById("overlay-eyebrow"),
  title: document.getElementById("overlay-title"),
  desc: document.getElementById("overlay-desc"),
  best: document.getElementById("overlay-best"),
  photoWrap: document.getElementById("photo-wrap"),
  photo: document.getElementById("result-photo"),
  stars: document.getElementById("result-stars"),
  breakdown: document.getElementById("result-breakdown"),
  hint: document.getElementById("overlay-hint"),
  button: document.getElementById("start-btn"),
};
ui.skillDjValue = ui.skillDj.querySelector("b");
ui.skillLaValue = ui.skillLa.querySelector("b");
ui.skillSfValue = ui.skillSf.querySelector("b");

const input = createInput(canvas, W, H);
input.bindButton(document.getElementById("touch-left"), "left");
input.bindButton(document.getElementById("touch-right"), "right");
input.bindButton(document.getElementById("touch-jump"), "jump");

// --- 像素渲染底座：960×540 固定 backing store，CSS 整数倍放大（窄屏等比缩小）---
canvas.width = W;
canvas.height = H;
ctx.imageSmoothingEnabled = false;

let coarsePointer = false;
try {
  coarsePointer = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
} catch {
  coarsePointer = false;
}

function layout() {
  const pad = 12;
  const header = document.querySelector(".topbar");
  const headerH = header ? header.offsetHeight + 8 : 0;
  const footerH = footer ? footer.offsetHeight + 8 : 0;
  const availW = Math.max(160, window.innerWidth - pad * 2);
  const availH = Math.max(120, window.innerHeight - pad * 2 - headerH - footerH);
  const fit = Math.min(availW / W, availH / H);
  // ≥1 取整数倍；<1 用等比小数缩放，保证整张画布可见
  const scale = fit >= 1 ? Math.floor(fit) : fit;
  const cw = Math.max(1, Math.round(W * scale));
  const ch = Math.max(1, Math.round(H * scale));
  stage.style.width = `${cw}px`;
  stage.style.height = `${ch}px`;
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  stage.style.setProperty("--scale", String(scale));
  stage.classList.toggle("is-compact", scale < 1);
}
layout();
window.addEventListener("resize", layout);
window.addEventListener("orientationchange", layout);

// --- 音效：WebAudio 即时合成，零资源、失败静默 ---
let audio = null;
let muted = false;

function ensureAudio() {
  if (audio) {
    if (audio.state === "suspended") audio.resume().catch(() => {});
    return;
  }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audio = new AC();
  } catch {
    audio = null;
  }
}

function tone({ freq = 440, endFreq = freq, dur = 0.1, type = "sine", vol = 0.05, delay = 0 }) {
  if (!audio || muted) return;
  try {
    const t0 = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(audio.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.04);
  } catch {
    // 音频失败不影响游戏
  }
}

const sfx = {
  start: () => {
    tone({ freq: 440, endFreq: 660, dur: 0.12, type: "triangle", vol: 0.05 });
    tone({ freq: 660, endFreq: 880, dur: 0.14, type: "triangle", vol: 0.05, delay: 0.1 });
  },
  jump: () => tone({ freq: 340, endFreq: 580, dur: 0.1, type: "square", vol: 0.035 }),
  doubleJump: () => {
    tone({ freq: 500, endFreq: 900, dur: 0.12, type: "square", vol: 0.04 });
    tone({ freq: 900, endFreq: 1200, dur: 0.1, type: "triangle", vol: 0.04, delay: 0.05 });
  },
  land: () => tone({ freq: 150, endFreq: 78, dur: 0.09, type: "triangle", vol: 0.06 }),
  reach: () => tone({ freq: 620, endFreq: 760, dur: 0.09, type: "triangle", vol: 0.035 }),
  grab: () => {
    tone({ freq: 520, endFreq: 820, dur: 0.1, type: "triangle", vol: 0.06 });
    tone({ freq: 780, endFreq: 1080, dur: 0.12, type: "triangle", vol: 0.05, delay: 0.07 });
  },
  pull: () => tone({ freq: 300, endFreq: 480, dur: 0.14, type: "triangle", vol: 0.04 }),
  whiff: () => tone({ freq: 190, endFreq: 90, dur: 0.12, type: "sawtooth", vol: 0.03 }),
  fail: () => {
    tone({ freq: 260, endFreq: 70, dur: 0.3, type: "square", vol: 0.055 });
    tone({ freq: 130, endFreq: 55, dur: 0.34, type: "triangle", vol: 0.06, delay: 0.04 });
  },
  medal: () => {
    tone({ freq: 880, dur: 0.08, type: "triangle", vol: 0.05 });
    tone({ freq: 1320, dur: 0.14, type: "triangle", vol: 0.05, delay: 0.07 });
  },
  skill: () => {
    [523, 784, 1047, 1319].forEach((freq, index) => {
      tone({ freq, dur: 0.13, type: "triangle", vol: 0.055, delay: index * 0.07 });
    });
  },
  checkpoint: () => {
    tone({ freq: 660, dur: 0.09, type: "triangle", vol: 0.055 });
    tone({ freq: 880, dur: 0.1, type: "triangle", vol: 0.055, delay: 0.09 });
    tone({ freq: 1100, dur: 0.18, type: "triangle", vol: 0.055, delay: 0.18 });
  },
  finish: () => {
    const notes = [523, 659, 784, 1047, 1319];
    notes.forEach((freq, index) => {
      tone({ freq, dur: 0.16, type: "triangle", vol: 0.055, delay: index * 0.09 });
    });
  },
  timeout: () => {
    tone({ freq: 392, endFreq: 294, dur: 0.22, type: "triangle", vol: 0.055 });
    tone({ freq: 294, endFreq: 196, dur: 0.34, type: "triangle", vol: 0.055, delay: 0.2 });
  },
};

function toggleMute() {
  muted = !muted;
}

function loadBest() {
  try {
    return Number(localStorage.getItem(BEST_KEY) || 0) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // 隐私模式下写入失败不影响游戏
  }
}

// --- 游戏状态 ---
const cam = { x: 0, y: 0 };

function createPlayer() {
  return {
    x: LEVEL.start.x,
    y: LEVEL.start.y,
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: true,
    mode: "normal", // normal | grabbing | hanging | pulling | sliding
    coyote: COYOTE_TIME,
    jumpBuffer: 0,
    runPhase: 0,
    squash: 0,
  };
}

function createSkills() {
  return {
    doubleJump: { unlocked: false, uses: 0, max: DOUBLE_JUMP_USES },
    longArm: { unlocked: false },
    slowFall: { unlocked: false },
  };
}

const game = {
  state: "ready", // ready | playing | over
  time: 0,
  elapsed: 0,
  timeLeft: TOTAL_TIME,
  completed: false,
  falls: 0,
  whiffs: 0,
  grabs: 0,
  stage: 0,
  checkpointIndex: 0,
  checkpoint: { x: LEVEL.start.x, y: LEVEL.start.y, holdIndex: 0 },
  medalsCollected: 0,
  skills: createSkills(),
  armLength: ARM_LENGTH,
  score: 0,
  stars: 0,
  best: loadBest(),
  player: createPlayer(),
  holds: LEVEL.holds.map((hold, index) => ({
    ...hold,
    used: false,
    tilt: -0.35 + (index % 3) * 0.34,
    phase: index * 1.9,
  })),
  medals: LEVEL.medals.map((medal) => ({ ...medal, collected: false })),
  packs: LEVEL.packs.map((pack) => ({ ...pack, unlocked: false, progress: 0 })),
  grab: null,
  hang: null,
  pull: null,
  slide: null,
  particles: [],
  floaters: [],
  trail: [],
  shake: 0,
  failFlash: 0,
  finishFlash: 0,
  penaltyPulse: 0,
  armSnap: 0,
  dustTimer: 0,
  camAnchorY: LEVEL.start.y,
  rng: mulberry32(0xc11b5),
  aim: {
    shoulder: { x: 0, y: 0 },
    cursor: { x: 0, y: 0 },
    hand: { x: 0, y: 0, taut: false },
    targetHold: null,
    hoverHold: null,
    pullHold: null,
  },
};

// 调试 / 自动化验证用的只读句柄（不影响玩法）
window.__traeClimb = { game, cam, LEVEL, W, H, ARM_LENGTH, startRun };

// --- 小工具 ---
function approach(value, target, delta) {
  if (value < target) return Math.min(target, value + delta);
  if (value > target) return Math.max(target, value - delta);
  return target;
}

function getShoulder(player) {
  return { x: player.x + player.facing * 2, y: player.y - SHOULDER_Y };
}

function roundRectPath(x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fillPixelCircle(cx, cy, r, color, step = 4) {
  ctx.fillStyle = color;
  for (let dy = -r; dy < r; dy += step) {
    const yy = dy + step / 2;
    const half = Math.sqrt(Math.max(0, r * r - yy * yy));
    const x0 = Math.round(cx - half);
    const x1 = Math.round(cx + half);
    ctx.fillRect(x0, Math.round(cy + dy), x1 - x0, step);
  }
}

function burst(x, y, hue, count = 12, speed = 160) {
  for (let i = 0; i < count; i += 1) {
    const angle = game.rng() * Math.PI * 2;
    const v = speed * (0.35 + game.rng() * 0.85);
    game.particles.push({
      x,
      y,
      vx: Math.cos(angle) * v,
      vy: Math.sin(angle) * v - 30,
      life: 0.35 + game.rng() * 0.35,
      maxLife: 0.7,
      size: Math.round(2 + game.rng() * 3),
      color: `hsl(${hue + (game.rng() - 0.5) * 30} 95% ${62 + game.rng() * 14}%)`,
      gravity: 280,
    });
  }
  if (game.particles.length > 260) game.particles.splice(0, game.particles.length - 260);
}

function dust(x, y, count = 3, dir = 0) {
  for (let i = 0; i < count; i += 1) {
    game.particles.push({
      x: x + (game.rng() - 0.5) * 8,
      y: y - 2 - game.rng() * 4,
      vx: dir * (20 + game.rng() * 50) + (game.rng() - 0.5) * 30,
      vy: -20 - game.rng() * 50,
      life: 0.22 + game.rng() * 0.2,
      maxLife: 0.42,
      size: 2 + Math.round(game.rng() * 2),
      color: "rgba(170, 190, 235, 0.55)",
      gravity: -10,
    });
  }
}

function addFloater(text, x, y, color) {
  // 同一位置的旧飘字让位，避免「抓住 / 上来了 / 检查点」叠在一起
  game.floaters = game.floaters.filter((f) => Math.hypot(f.x - x, f.y - y) > 70);
  game.floaters.push({ text, x, y, life: 1.05, maxLife: 1.05, color });
}

// --- 流程控制 ---
let lastHud = { timer: "", medals: "", falls: "", dj: "", la: "", sf: "" };

function resetRun() {
  game.elapsed = 0;
  game.timeLeft = TOTAL_TIME;
  game.completed = false;
  game.falls = 0;
  game.whiffs = 0;
  game.grabs = 0;
  game.stage = 0;
  game.checkpointIndex = 0;
  game.checkpoint = { x: LEVEL.start.x, y: LEVEL.start.y, holdIndex: 0 };
  game.medalsCollected = 0;
  game.skills = createSkills();
  game.armLength = ARM_LENGTH;
  game.score = 0;
  game.stars = 0;
  game.player = createPlayer();
  for (const hold of game.holds) hold.used = false;
  for (const medal of game.medals) medal.collected = false;
  for (const pack of game.packs) {
    pack.unlocked = false;
    pack.progress = 0;
  }
  game.grab = null;
  game.hang = null;
  game.pull = null;
  game.slide = null;
  game.particles.length = 0;
  game.floaters.length = 0;
  game.trail.length = 0;
  game.shake = 0;
  game.failFlash = 0;
  game.finishFlash = 0;
  game.penaltyPulse = 0;
  game.armSnap = 0;
  game.dustTimer = 0;
  game.camAnchorY = LEVEL.start.y;
  lastHud = { timer: "", medals: "", falls: "", dj: "", la: "", sf: "" };
}

function startRun() {
  ensureAudio();
  resetRun();
  game.state = "playing";
  input.flushAll();
  ui.overlay.hidden = true;
  canvas.style.cursor = "none";
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  updateCamera(0, true);
  updateAim();
  syncHud();
  sfx.start();
}

function finishRun(completed) {
  if (game.state === "over") return;
  game.state = "over";
  game.completed = Boolean(completed);
  game.grab = null;
  game.hang = null;
  game.pull = null;
  game.slide = null;
  const p = game.player;
  p.vx = 0;
  p.vy = 0;
  p.mode = "normal";

  if (game.completed) {
    // 登顶：把终点附近的勋章一并收下（合影勋章）
    for (const medal of game.medals) {
      if (!medal.collected && Math.hypot(medal.x - LEVEL.finish.x, medal.y - LEVEL.finish.y) <= 140) {
        medal.collected = true;
        game.medalsCollected += 1;
      }
    }
    game.finishFlash = 1;
    game.shake = Math.max(game.shake, 0.4);
    burst(LEVEL.finish.x, LEVEL.finish.y - 70, 46, 34, 260);
    burst(LEVEL.finish.x, LEVEL.finish.y - 70, 168, 22, 220);
    sfx.finish();
  } else {
    game.shake = Math.max(game.shake, 0.3);
    sfx.timeout();
  }

  game.score = calcScore(game.medalsCollected, game.timeLeft, game.falls);
  game.stars = calcStars(game.score, game.falls, game.completed);
  if (game.score > game.best) {
    game.best = game.score;
    saveBest(game.best);
  }
  input.flushAll();
  updateStage();
  syncHud();
  showOverlay("over");
}

function fail() {
  const p = game.player;
  if (p.mode === "sliding") return;
  game.falls += 1;
  game.timeLeft = Math.max(0, game.timeLeft - PENALTY_SECONDS);
  game.penaltyPulse = 1;
  game.grab = null;
  game.hang = null;
  game.pull = null;
  p.mode = "sliding";
  p.vx = 0;
  p.vy = 0;
  p.grounded = false;
  p.squash = 0;
  game.armSnap = 0;

  const fromX = clamp(p.x, 0, WORLD_W);
  const fromY = Math.min(p.y, WORLD_H + 30);
  const toX = game.checkpoint.x;
  const toY = game.checkpoint.y;
  const dist = Math.hypot(toX - fromX, toY - fromY);
  game.slide = {
    t: 0,
    dur: clamp(0.34 + dist / 2600, SLIDE_MIN, SLIDE_MAX),
    fromX,
    fromY,
    toX,
    toY,
  };
  game.holds.forEach((hold, index) => {
    if (index >= game.checkpoint.holdIndex) hold.used = false;
  });
  game.failFlash = 1;
  game.shake = Math.max(game.shake, 0.5);
  addFloater(
    `滑回检查点  -${PENALTY_SECONDS} 秒`,
    fromX,
    Math.min(fromY, cam.y + H - 120) - 34,
    "#ff8b8b",
  );
  sfx.fail();
  syncHud();
}

function showOverlay(kind) {
  ui.overlay.hidden = false;
  ui.overlay.dataset.mode = kind;
  canvas.style.cursor = "default";
  if (kind === "over") {
    const win = game.completed;
    ui.eyebrow.textContent = win ? "登顶成功 · 三人合影" : "时间到 · 下次再来";
    ui.title.textContent = win ? "登顶成功！" : "时间到！";
    ui.desc.textContent = win
      ? "两个人，一只手——搭把手，把 Trae 小人拉上了山顶！"
      : `还差一点！停在「${LEVEL.checkpoints[game.checkpointIndex].label}」，再来一次。`;
    ui.photoWrap.hidden = !win;
    if (win) renderPhoto(ui.photo, game.time);
    ui.stars.textContent = "★".repeat(game.stars) + "☆".repeat(3 - game.stars);
    const m = game.medalsCollected;
    const s = Math.floor(game.timeLeft);
    ui.breakdown.innerHTML =
      `<span>勋章 ${m} × 100 = +${m * 100}</span>` +
      `<span>剩余 ${s} 秒 × 15 = +${s * 15}</span>` +
      `<span>滑落 ${game.falls} × 60 = −${game.falls * 60}</span>` +
      `<span class="total">总分 ${game.score} · 历史最佳 ${game.best}</span>`;
    ui.hint.textContent = "空格 / 回车 / 点击按钮 再来一次 · R 重开 · M 静音";
    ui.button.textContent = "再爬一次";
  } else {
    ui.eyebrow.textContent = "TRAE x GameJam 2026 · trae线下创作";
    ui.title.textContent = "搭把手 · 一起上山";
    ui.desc.textContent = "一个人管腿，一个人管手——搭把手，把 Trae 小人拉上山顶！";
    ui.best.textContent = game.best > 0 ? `历史最佳：${game.best} 分` : "历史最佳：暂无";
    ui.hint.textContent = "空格 / 回车 / 点击按钮开始 · R 重开 · M 静音";
    ui.button.textContent = "开始爬山";
  }
}

// --- 更新：相机 / 瞄准 ---
function updateCamera(dt, snap = false) {
  const p = game.player;
  const tx = 0;
  // 垂直相机：普通跳跃 / 抓握判定期间锁定锚点，岩点在屏幕上不随跳跃漂移，
  // P2 可以提前把鼠标放到岩点上等亮圈；落地 / 拉拽 / 滑回时跟随。
  const airborneAnchor = (p.mode === "normal" || p.mode === "grabbing") && !p.grounded;
  if (airborneAnchor) {
    if (p.y > game.camAnchorY + 150) game.camAnchorY = p.y - 150;
    else if (p.y < game.camAnchorY - 150) game.camAnchorY = p.y + 150;
  } else {
    game.camAnchorY = p.y;
  }
  const ty = clamp(game.camAnchorY - H * 0.64, 0, WORLD_H - H);
  if (snap) {
    cam.x = tx;
    cam.y = ty;
    return;
  }
  const k = 1 - Math.pow(0.001, dt);
  cam.x += (tx - cam.x) * k;
  cam.y += (ty - cam.y) * k;
}

function updateAim() {
  const p = game.player;
  const shoulder = getShoulder(p);
  const cursor = { x: cam.x + input.pointer.x, y: cam.y + input.pointer.y };
  const normal = p.mode === "normal";
  const aim = game.aim;
  aim.shoulder = shoulder;
  aim.cursor = cursor;
  aim.targetHold = normal ? pickTargetHold(game.holds, shoulder, cursor, game.armLength) : null;
  aim.hoverHold = normal ? nearestHold(game.holds, cursor) : null;
  aim.hand = computeHand(shoulder, cursor, game.armLength);
  aim.pullHold = game.grab ? game.grab.hold : game.hang ? game.hang.hold : game.pull ? game.pull.hold : null;
}

// --- 更新：玩家 ---
function overlapsPlatform(px, py, plat) {
  return aabbOverlap(
    px - PLAYER_HALF_W,
    py - PLAYER_HEIGHT,
    PLAYER_HALF_W * 2,
    PLAYER_HEIGHT,
    plat.x,
    plat.y,
    plat.w,
    plat.h,
  );
}

function moveAndCollide(dt, dy) {
  const p = game.player;

  // X 轴
  p.x += p.vx * dt;
  for (const plat of LEVEL.platforms) {
    if (!overlapsPlatform(p.x, p.y, plat)) continue;
    if (p.vx > 0) p.x = plat.x - PLAYER_HALF_W;
    else if (p.vx < 0) p.x = plat.x + plat.w + PLAYER_HALF_W;
    p.vx = 0;
  }
  p.x = clamp(p.x, PLAYER_HALF_W, WORLD_W - PLAYER_HALF_W);

  // Y 轴
  p.y += dy;
  p.grounded = false;
  for (const plat of LEVEL.platforms) {
    if (!overlapsPlatform(p.x, p.y, plat)) continue;
    if (p.vy >= 0) {
      p.y = plat.y;
      p.vy = 0;
      p.grounded = true;
    } else {
      p.y = plat.y + plat.h + PLAYER_HEIGHT;
      p.vy = 0;
    }
  }
}

function updatePlayerNormal(dt) {
  const p = game.player;
  const left = input.left();
  const right = input.right();
  const dir = (right ? 1 : 0) - (left ? 1 : 0);
  if (dir !== 0) p.facing = dir;

  if (dir !== 0) {
    const accel = p.grounded ? RUN_ACCEL : AIR_ACCEL;
    p.vx = approach(p.vx, dir * RUN_SPEED, accel * dt);
  } else if (p.grounded) {
    p.vx = approach(p.vx, 0, GROUND_FRICTION * dt);
  } else {
    p.vx = approach(p.vx, 0, AIR_ACCEL * 0.3 * dt);
  }

  if (input.consumeJump()) p.jumpBuffer = JUMP_BUFFER;
  p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
  p.coyote = p.grounded ? COYOTE_TIME : Math.max(0, p.coyote - dt);

  if (p.jumpBuffer > 0 && p.coyote > 0) {
    p.vy = -JUMP_V;
    p.grounded = false;
    p.coyote = 0;
    p.jumpBuffer = 0;
    p.squash = -0.35;
    dust(p.x, p.y, 4);
    sfx.jump();
  }

  // 松开空格提前收力：点按小跳，按住满跳（满跳 64px）
  if (!input.jumpHeld() && p.vy < -JUMP_CUT) p.vy = -JUMP_CUT;
  // 缓降：解锁后下落时按住跳跃键会减速
  if (game.skills.slowFall.unlocked && input.jumpHeld() && p.vy > SLOW_FALL_SPEED) {
    p.vy = SLOW_FALL_SPEED;
  }

  // Verlet 积分：跳跃高度精确等于 JUMP_HEIGHT（64px）
  const dy = p.vy * dt + 0.5 * GRAVITY * dt * dt;
  p.vy = Math.min(p.vy + GRAVITY * dt, MAX_FALL_SPEED);

  const wasGrounded = p.grounded;
  const impact = p.vy;
  moveAndCollide(dt, dy);

  if (!wasGrounded && p.grounded && impact > 200) {
    p.squash = clamp(impact / 1400, 0.15, 0.5);
    dust(p.x, p.y, impact > 600 ? 8 : 4);
    game.shake = Math.max(game.shake, clamp(impact / 4000, 0.06, 0.22));
    sfx.land();
  }

  if (p.grounded && Math.abs(p.vx) > 40) {
    p.runPhase += Math.abs(p.vx) * dt * 0.06;
  }
  if (p.grounded && Math.abs(p.vx) > 120) {
    game.dustTimer -= dt;
    if (game.dustTimer <= 0) {
      game.dustTimer = 0.085;
      dust(p.x - p.facing * 10, p.y, 2, -p.facing);
    }
  }
  p.squash = approach(p.squash, 0, dt * 2.6);

  if (p.y > KILL_Y) fail();
}

function startGrab(hold) {
  const p = game.player;
  const aim = game.aim;
  p.mode = "grabbing";
  p.vx = 0;
  p.vy = 0;
  p.grounded = false;
  p.squash = -0.2;
  game.grab = {
    hold,
    t: 0,
    dur: GRAB_WINDOW,
    cursorX: aim.cursor.x,
    cursorY: aim.cursor.y,
  };
  game.armSnap = 0;
  sfx.reach();
}

function updateGrab(dt) {
  const p = game.player;
  const grab = game.grab;
  if (!grab) {
    p.mode = "normal";
    return;
  }
  grab.t += dt;
  if (grab.t < grab.dur) return;
  const hold = grab.hold;
  game.grab = null;
  if (hold) {
    // 0.30s 判定窗口通过 → 抓住：悬挂 0.8s → 拉上 0.35s
    hold.used = true;
    game.grabs += 1;
    p.mode = "hanging";
    p.x = hold.x + 4;
    p.y = hold.y + 42;
    p.vx = 0;
    p.vy = 0;
    p.grounded = false;
    p.facing = hold.landing.x >= hold.x ? 1 : -1;
    game.hang = { hold, t: 0, dur: HANG_DURATION };
    game.shake = Math.max(game.shake, 0.2);
    burst(hold.x, hold.y, hold.hue, 14, 170);
    addFloater("抓住!", hold.x, hold.y - 34, "#ffd166");
    sfx.grab();
  } else {
    // 判定窗口内没有可抓岩点 → 滑回最近检查点，扣 3 秒，不死
    game.whiffs += 1;
    addFloater("抓空了!", grab.cursorX, grab.cursorY - 26, "#ffb0b0");
    fail();
  }
}

function updateHang(dt) {
  const p = game.player;
  const hang = game.hang;
  if (!hang) {
    p.mode = "normal";
    return;
  }
  hang.t += dt;
  if (hang.t < hang.dur) return;
  const hold = hang.hold;
  game.hang = null;
  p.mode = "pulling";
  game.pull = {
    hold,
    t: 0,
    dur: PULL_DURATION,
    fromX: p.x,
    fromY: p.y,
    toX: hold.landing.x,
    toY: hold.landing.y,
  };
  sfx.pull();
}

function updatePull(dt) {
  const p = game.player;
  const pull = game.pull;
  if (!pull) {
    p.mode = "normal";
    return;
  }
  pull.t += dt;
  const k = clamp(pull.t / pull.dur, 0, 1);
  const e = easeInOutCubic(k);
  p.x = lerp(pull.fromX, pull.toX, e);
  p.y = lerp(pull.fromY, pull.toY, e) - Math.sin(k * Math.PI) * 10;
  if (k >= 1) {
    p.x = pull.toX;
    p.y = pull.toY;
    p.mode = "normal";
    p.grounded = true;
    p.vx = 0;
    p.vy = 0;
    p.squash = 0.35;
    game.pull = null;
    game.shake = Math.max(game.shake, 0.2);
    burst(p.x, p.y - 8, pull.hold.hue, 10, 130);
    dust(p.x, p.y, 5);
    addFloater("上来了!", p.x, p.y - 66, "#8ef7c4");
    input.flushJump();
    sfx.land();
  }
}

function updateSlide(dt) {
  const p = game.player;
  const slide = game.slide;
  if (!slide) {
    p.mode = "normal";
    return;
  }
  slide.t += dt;
  const k = clamp(slide.t / slide.dur, 0, 1);
  const e = easeInOutCubic(k);
  p.x = lerp(slide.fromX, slide.toX, e);
  p.y = lerp(slide.fromY, slide.toY, e) - Math.sin(k * Math.PI) * 26;
  game.trail.push({ x: p.x, y: p.y, life: 0.3, maxLife: 0.3 });
  if (k >= 1) {
    p.x = slide.toX;
    p.y = slide.toY;
    p.mode = "normal";
    p.grounded = true;
    p.vx = 0;
    p.vy = 0;
    p.facing = 1;
    p.jumpBuffer = 0;
    p.coyote = COYOTE_TIME;
    game.slide = null;
    input.flushJump();
    updateCamera(0, true);
    burst(p.x, p.y - 20, 195, 12, 120);
    addFloater("回到检查点", p.x, p.y - 128, "#b9d7ff");
  }
}

function triggerDoubleJump() {
  const p = game.player;
  const dj = game.skills.doubleJump;
  dj.uses = Math.max(0, dj.uses - 1);
  p.vy = -JUMP_V;
  p.grounded = false;
  p.coyote = 0;
  p.jumpBuffer = 0;
  p.squash = -0.3;
  game.armSnap = 0;
  burst(p.x, p.y - 20, 186, 14, 150);
  dust(p.x, p.y, 4);
  addFloater(`二段跳! 剩 ${dj.uses} 次`, p.x, p.y - 72, "#8ef3f6");
  sfx.doubleJump();
  syncHud();
}

function handleClick() {
  const aim = game.aim;
  const p = game.player;
  if (aim.targetHold) {
    startGrab(aim.targetHold);
    return;
  }
  // 二段跳：P1 跳起后 P2 点一下「上拉」触发第二段（没有可抓岩点时）
  if (!p.grounded && game.skills.doubleJump.uses > 0) {
    triggerDoubleJump();
    return;
  }
  game.whiffs += 1;
  game.armSnap = 0.18;
  const hover = aim.hoverHold;
  if (hover) {
    addFloater("够不到 · 臂长有限", hover.x, hover.y - 42, "#ff9c9c");
    burst(hover.x, hover.y, 0, 4, 70);
  }
  sfx.whiff();
  fail();
}

function collectMedals() {
  const p = game.player;
  if (p.mode === "sliding") return;
  const cx = p.x;
  const cy = p.y - 23;
  for (const medal of game.medals) {
    if (medal.collected) continue;
    if (Math.hypot(medal.x - cx, medal.y - cy) <= MEDAL_RADIUS) {
      medal.collected = true;
      game.medalsCollected += 1;
      burst(medal.x, medal.y, 46, 16, 190);
      addFloater(`+100 勋章 ${game.medalsCollected}/${game.medals.length}`, medal.x, medal.y - 22, "#ffe066");
      sfx.medal();
      syncHud();
    }
  }
}

function unlockPack(pack) {
  pack.unlocked = true;
  pack.progress = pack.requiresStill;
  const skill = game.skills[pack.skill];
  let label = "";
  if (pack.skill === "doubleJump") {
    skill.unlocked = true;
    skill.uses = skill.max;
    label = "获得技能：二段跳 ×3（跳起后 P2 点「上拉」）";
  } else if (pack.skill === "longArm") {
    skill.unlocked = true;
    game.armLength = LONG_ARM_LENGTH;
    label = "获得技能：长臂 180→252!";
  } else if (pack.skill === "slowFall") {
    skill.unlocked = true;
    label = "获得技能：缓降（下落时按住跳跃减速）";
  }
  burst(pack.x, pack.y, 46, 24, 230);
  burst(pack.x, pack.y, 186, 14, 180);
  addFloater(label, pack.x, pack.y - 44, "#ffe066");
  game.shake = Math.max(game.shake, 0.25);
  sfx.skill();
  syncHud();
}

function updatePacks(dt) {
  const p = game.player;
  if (p.mode === "sliding") return;
  const cx = p.x;
  const cy = p.y - 23;
  for (const pack of game.packs) {
    if (pack.unlocked) continue;
    const near = Math.hypot(pack.x - cx, pack.y - cy) <= PACK_RADIUS;
    if (!near) {
      pack.progress = 0;
      continue;
    }
    if (pack.requiresStill > 0) {
      // 长臂：需 P1 站稳 0.3 秒
      if (p.mode === "normal" && p.grounded && Math.abs(p.vx) < 8) {
        pack.progress = Math.min(pack.requiresStill, pack.progress + dt);
      } else {
        pack.progress = 0;
      }
      if (pack.progress >= pack.requiresStill) unlockPack(pack);
    } else {
      unlockPack(pack);
    }
  }
}

function checkProgress() {
  const p = game.player;
  if (p.mode !== "normal" || !p.grounded) return;

  for (let i = game.checkpointIndex + 1; i < LEVEL.checkpoints.length; i += 1) {
    const cp = LEVEL.checkpoints[i];
    if (Math.abs(p.x - cp.x) <= cp.r && Math.abs(p.y - cp.y) < 10) {
      game.checkpointIndex = i;
      game.checkpoint = { x: cp.respawn.x, y: cp.respawn.y, holdIndex: cp.holdIndex };
      burst(cp.x, cp.y - 52, 150, 20, 210);
      addFloater(`检查点 ${i}/2 已激活!`, cp.x, cp.y - 132, "#8ef7c4");
      game.shake = Math.max(game.shake, 0.25);
      sfx.checkpoint();
      updateStage();
      syncHud();
    }
  }

  if (Math.abs(p.x - LEVEL.finish.x) <= LEVEL.finish.r && Math.abs(p.y - LEVEL.finish.y) < 10) {
    finishRun(true);
  }
}

function updateStage() {
  let stage = game.checkpointIndex;
  if (game.state === "over" && game.completed) stage = 3;
  if (stage !== game.stage) {
    game.stage = stage;
    syncStage();
  }
}

function updateFx(dt) {
  game.shake = Math.max(0, game.shake - dt * 2.2);
  game.failFlash = Math.max(0, game.failFlash - dt * 1.8);
  game.finishFlash = Math.max(0, game.finishFlash - dt * 1.1);
  game.penaltyPulse = Math.max(0, game.penaltyPulse - dt * 2);
  game.armSnap = Math.max(0, game.armSnap - dt);

  for (let i = game.particles.length - 1; i >= 0; i -= 1) {
    const pt = game.particles[i];
    pt.life -= dt;
    if (pt.life <= 0) {
      game.particles.splice(i, 1);
      continue;
    }
    pt.vy += pt.gravity * dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vx *= 1 - 1.8 * dt;
  }
  for (let i = game.floaters.length - 1; i >= 0; i -= 1) {
    const f = game.floaters[i];
    f.life -= dt;
    if (f.life <= 0) {
      game.floaters.splice(i, 1);
      continue;
    }
    f.y -= 34 * dt;
  }
  for (let i = game.trail.length - 1; i >= 0; i -= 1) {
    game.trail[i].life -= dt;
    if (game.trail[i].life <= 0) game.trail.splice(i, 1);
  }
}

function update(dt) {
  game.time += dt;
  if (input.consumeMute()) toggleMute();
  if (input.consumeRestart()) {
    startRun();
    return;
  }

  if (game.state === "ready" || game.state === "over") {
    updateFx(dt);
    updateCamera(dt);
    updateAim();
    if (input.consumeConfirm()) startRun();
    return;
  }

  // playing
  game.elapsed += dt;
  game.timeLeft -= dt;
  if (game.timeLeft <= 0) {
    game.timeLeft = 0;
    finishRun(false);
    return;
  }

  const p = game.player;
  if (p.mode === "sliding") updateSlide(dt);
  else if (p.mode === "grabbing") updateGrab(dt);
  else if (p.mode === "hanging") updateHang(dt);
  else if (p.mode === "pulling") updatePull(dt);
  else updatePlayerNormal(dt);

  updateCamera(dt);
  updateAim();
  input.consumeConfirm(); // 游玩中丢弃「确认键」，避免空格跳跃残留到结算面板

  if (input.consumeClick() && p.mode === "normal" && game.state === "playing") {
    handleClick();
  }
  collectMedals();
  updatePacks(dt);
  checkProgress();
  updateStage();
  updateFx(dt);
  syncHud();
}

// --- HUD ---
function setHud(key, el, text) {
  if (lastHud[key] === text) return;
  lastHud[key] = text;
  el.textContent = text;
}

function syncStage() {
  for (const pill of ui.stagePills) {
    const index = Number(pill.dataset.stage);
    pill.classList.toggle("is-active", index === game.stage);
    pill.classList.toggle("is-done", index < game.stage);
  }
}

function syncHud() {
  const dj = game.skills.doubleJump;
  const la = game.skills.longArm;
  const sf = game.skills.slowFall;
  setHud("timer", ui.timer, formatTime(game.timeLeft));
  ui.timer.classList.toggle("is-penalty", game.penaltyPulse > 0);
  setHud("medals", ui.medals, `${game.medalsCollected}/${game.medals.length}`);
  setHud("falls", ui.falls, String(game.falls));
  ui.skillDj.classList.toggle("is-on", dj.unlocked && dj.uses > 0);
  ui.skillDj.classList.toggle("is-empty", dj.unlocked && dj.uses === 0);
  setHud("dj", ui.skillDjValue, dj.unlocked ? `×${dj.uses}` : "未解锁");
  ui.skillLa.classList.toggle("is-on", la.unlocked);
  setHud("la", ui.skillLaValue, la.unlocked ? "252" : "180");
  ui.skillSf.classList.toggle("is-on", sf.unlocked);
  setHud("sf", ui.skillSfValue, sf.unlocked ? "已解锁" : "未解锁");
  syncStage();
}

// --- 渲染：背景 ---
const stars = [];
for (let i = 0; i < 90; i += 1) {
  stars.push({
    x: (i * 197.3 + 41) % W,
    y: (i * 83.7 + 23) % (H * 0.62),
    r: 0.6 + ((i * 7) % 5) * 0.28,
    phase: i * 0.7,
  });
}

function drawRidge(factor, baseY, amp, freq, seed, color) {
  const offset = cam.y * factor;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-10, H + 10);
  for (let sx = -10; sx <= W + 10; sx += 20) {
    const wx = sx + offset;
    const h =
      Math.sin(wx * freq + seed) * amp +
      Math.sin(wx * freq * 2.37 + seed * 1.9) * amp * 0.42 +
      Math.sin(wx * freq * 0.53 + seed * 0.7) * amp * 0.55;
    ctx.lineTo(sx, Math.round(baseY - Math.abs(h) * 0.9 - 10));
  }
  ctx.lineTo(W + 10, H + 10);
  ctx.closePath();
  ctx.fill();
}

function drawBackground(time) {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#060a1c");
  sky.addColorStop(0.45, "#131b40");
  sky.addColorStop(0.78, "#2a2452");
  sky.addColorStop(1, "#3d2c58");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  for (const star of stars) {
    let y = (star.y - cam.y * 0.03) % H;
    if (y < 0) y += H;
    const alpha = 0.2 + 0.55 * (0.5 + 0.5 * Math.sin(time * 1.6 + star.phase));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#dfe9ff";
    ctx.fillRect(Math.round(star.x), Math.round(y), Math.ceil(star.r * 2), Math.ceil(star.r * 2));
  }
  ctx.globalAlpha = 1;

  // 月亮（像素圆）
  const mx = Math.round(W * 0.8);
  const my = Math.round(H * 0.16 - cam.y * 0.02);
  fillPixelCircle(mx, my, 52, "rgba(255, 240, 200, 0.12)", 4);
  fillPixelCircle(mx, my, 34, "#ffeec2", 4);
  fillPixelCircle(mx - 10, my - 6, 7, "rgba(220, 196, 150, 0.45)", 4);
  fillPixelCircle(mx + 12, my + 9, 5, "rgba(220, 196, 150, 0.45)", 4);
  fillPixelCircle(mx + 4, my - 15, 4, "rgba(220, 196, 150, 0.45)", 4);

  // 远山三层视差：随攀登上升，到山顶时沉到画面下方
  const horizon = H * 0.74 + (1860 - cam.y) * 0.22;
  drawRidge(0.25, horizon + 30, 86, 0.0022, 1.7, "#1a2350");
  drawRidge(0.5, horizon + 86, 110, 0.0031, 4.2, "#141c40");
  drawRidge(0.8, horizon + 140, 80, 0.0048, 8.9, "#0f1634");

  // 底部薄雾
  const fog = ctx.createLinearGradient(0, H - 150, 0, H);
  fog.addColorStop(0, "rgba(60, 74, 140, 0)");
  fog.addColorStop(1, "rgba(60, 74, 140, 0.26)");
  ctx.fillStyle = fog;
  ctx.fillRect(0, H - 150, W, 150);
}

// --- 渲染：世界装饰 ---
function drawSign(x, groundY, text) {
  ctx.save();
  ctx.font = font(13);
  const textW = ctx.measureText(text).width;
  const boardW = Math.round(textW + 22);
  const boardH = 24;
  const boardX = Math.round(x);
  const boardY = Math.round(groundY - 86);
  ctx.fillStyle = "#2c3658";
  ctx.fillRect(Math.round(boardX + boardW / 2 - 3), boardY + boardH - 2, 6, 60);
  ctx.fillStyle = "rgba(16, 22, 48, 0.92)";
  roundRectPath(boardX, boardY, boardW, boardH, 7);
  ctx.fill();
  ctx.strokeStyle = "rgba(126, 150, 220, 0.55)";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = "#dbe5ff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, boardX + boardW / 2, boardY + boardH / 2 + 1);
  ctx.restore();
}

function drawDecor() {
  // 主山体剪影（世界坐标，竖向 2400）
  ctx.fillStyle = "#0b1128";
  ctx.beginPath();
  ctx.moveTo(120, WORLD_H);
  ctx.lineTo(100, 2200);
  ctx.lineTo(150, 2050);
  ctx.lineTo(110, 1900);
  ctx.lineTo(170, 1760);
  ctx.lineTo(140, 1600);
  ctx.lineTo(90, 1450);
  ctx.lineTo(110, 1300);
  ctx.lineTo(160, 1180);
  ctx.lineTo(140, 1000);
  ctx.lineTo(190, 880);
  ctx.lineTo(150, 720);
  ctx.lineTo(220, 600);
  ctx.lineTo(200, 520);
  ctx.lineTo(250, 480);
  ctx.lineTo(420, 470);
  ctx.lineTo(480, 520);
  ctx.lineTo(560, 640);
  ctx.lineTo(720, 680);
  ctx.lineTo(780, 780);
  ctx.lineTo(860, 880);
  ctx.lineTo(800, 1000);
  ctx.lineTo(880, 1120);
  ctx.lineTo(840, 1300);
  ctx.lineTo(900, 1460);
  ctx.lineTo(840, 1600);
  ctx.lineTo(880, 1760);
  ctx.lineTo(800, 1900);
  ctx.lineTo(860, 2060);
  ctx.lineTo(820, 2240);
  ctx.lineTo(840, WORLD_H);
  ctx.closePath();
  ctx.fill();

  // 岩壁裂纹
  ctx.strokeStyle = "rgba(120, 145, 210, 0.10)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i += 1) {
    const x = 170 + ((i * 137) % 560);
    const y = 600 + i * 112;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 24 - (i % 3) * 10, y + 150);
    ctx.stroke();
  }

  // 三段路牌
  drawSign(64, 2300, "① 山脚");
  drawSign(68, 1612, "② 岩壁");
  drawSign(506, 1104, "③ 冲顶");
}

// --- 渲染：平台 / 旗帜 / 岩点 ---
function drawPlatform(plat) {
  const { x, y, w, h } = plat;
  const body = ctx.createLinearGradient(0, y, 0, y + h);
  body.addColorStop(0, "#232c4e");
  body.addColorStop(1, "#10162e");
  ctx.fillStyle = body;
  roundRectPath(x, y, w, h, 6);
  ctx.fill();
  ctx.fillStyle = "rgba(5, 8, 20, 0.55)";
  ctx.fillRect(x + 5, y + h - 6, w - 10, 6);

  const topColor = plat.tone === "summit" ? "#dbe8ff" : plat.tone === "snow" ? "#eef6ff" : plat.tone === "ledge" ? "#8b9cc4" : "#3f8f78";
  const topLight = plat.tone === "summit" ? "#ffffff" : plat.tone === "snow" ? "#ffffff" : plat.tone === "ledge" ? "#c3d1ee" : "#66c79b";
  ctx.fillStyle = topColor;
  roundRectPath(x, y - 3, w, 11, 5);
  ctx.fill();
  ctx.fillStyle = topLight;
  ctx.fillRect(x + 7, y - 2, w - 14, 3);

  if (plat.tone === "ground") {
    ctx.strokeStyle = "#7fe0b0";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    for (let tx = x + 14; tx < x + w - 10; tx += 27) {
      const seed = Math.sin(tx * 0.37) * 0.5 + 0.5;
      const len = 5 + seed * 5;
      ctx.beginPath();
      ctx.moveTo(tx, y - 1);
      ctx.lineTo(tx - 3, y - 1 - len);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(tx, y - 1);
      ctx.lineTo(tx + 3, y - 1 - len * 0.8);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = "rgba(8, 12, 28, 0.35)";
    for (let tx = x + 22; tx < x + w - 14; tx += 38) {
      const seed = Math.abs(Math.sin(tx * 0.53 + y * 0.01));
      ctx.fillRect(tx, Math.round(y + 16 + seed * (h - 24)), 10 + Math.round(seed * 8), 4);
    }
  }
}

function bannerPath(x, top, w, h, time) {
  const wave = (k) => Math.sin(time * 4.5 + k * 4.5 + x * 0.02) * 4 * k;
  ctx.beginPath();
  ctx.moveTo(x + 2, top);
  for (let i = 1; i <= 8; i += 1) {
    const k = i / 8;
    ctx.lineTo(x + 2 + k * w, top + wave(k));
  }
  for (let i = 8; i >= 0; i -= 1) {
    const k = i / 8;
    ctx.lineTo(x + 2 + k * w, top + h + wave(k));
  }
  ctx.closePath();
}

function drawFlagPole(x, y, time, opts) {
  ctx.save();
  x = Math.round(x);
  y = Math.round(y);
  const poleH = 66;
  const w = 50;
  const h = 30;
  const top = y - poleH + 2;

  if (opts.active) {
    const glow = ctx.createRadialGradient(x + w * 0.4, top + h * 0.5, 4, x + w * 0.4, top + h * 0.5, 86);
    glow.addColorStop(0, "rgba(125, 255, 192, 0.3)");
    glow.addColorStop(1, "rgba(125, 255, 192, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x + w * 0.4, top + h * 0.5, 86, 0, Math.PI * 2);
    ctx.fill();
  }

  // 底座与旗杆
  ctx.fillStyle = "#2b3558";
  roundRectPath(x - 9, y - 5, 18, 7, 3);
  ctx.fill();
  ctx.strokeStyle = "#dfe7ff";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - poleH);
  ctx.stroke();

  // 顶部圆球
  ctx.fillStyle = opts.active ? "#7dffc0" : "#93a4cc";
  ctx.beginPath();
  ctx.arc(x, y - poleH - 4, 5, 0, Math.PI * 2);
  ctx.fill();

  // 旗面
  bannerPath(x, top, w, h, time);
  ctx.fillStyle = opts.active ? "#3ddc97" : "#5d6d98";
  ctx.fill();
  ctx.strokeStyle = "rgba(10, 14, 32, 0.65)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = opts.active ? "#0c2a1f" : "#e6ecff";
  ctx.font = font(12);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(opts.active ? "✓" : "CP", x + 2 + w * 0.42, top + h * 0.5 + 1);

  // 标签
  ctx.font = font(12);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const labelY = y - poleH - 18;
  const tw = ctx.measureText(opts.label).width;
  ctx.fillStyle = "rgba(8, 12, 28, 0.78)";
  roundRectPath(x - tw / 2 - 9, labelY - 14, tw + 18, 20, 10);
  ctx.fill();
  ctx.fillStyle = opts.active ? "#8ef7c4" : "#b9c6ea";
  ctx.fillText(opts.label, x, labelY);
  ctx.restore();
}

function drawFlags(time) {
  for (let i = 1; i < LEVEL.checkpoints.length; i += 1) {
    const cp = LEVEL.checkpoints[i];
    const active = game.checkpointIndex >= i;
    drawFlagPole(cp.x, cp.y, time, {
      active,
      label: active ? `检查点 ${i} 已激活` : `检查点 ${i}`,
    });
  }
}

function drawSummit(time) {
  const baseY = Math.round(500 - cam.y);
  if (baseY < -140 || baseY > H + 140) return;
  const poleX = 262;
  const topY = Math.round(500 - 88 - cam.y);
  // 旗杆
  ctx.fillStyle = "#d9d2c0";
  ctx.fillRect(poleX, topY, 4, baseY - topY);
  ctx.fillStyle = "#a89f88";
  ctx.fillRect(poleX + 3, topY, 1, baseY - topY);
  ctx.fillStyle = "#ffd166";
  ctx.fillRect(poleX - 2, topY - 6, 8, 8);
  // 红旗（像素波浪）
  for (let i = 0; i < 5; i += 1) {
    const wave = Math.round(Math.sin(time * 4 + i * 0.9) * 3);
    ctx.fillStyle = i % 2 === 0 ? "#ff5d5d" : "#ff7373";
    ctx.fillRect(poleX + 4, topY + 4 + i * 7 + wave, 44 - i * 2, 7);
  }
  ctx.fillStyle = "#ffd166";
  ctx.fillRect(poleX + 14, topY + 14, 6, 6);
  // 旗手 NPC
  drawFlagBearer(ctx, 240, Math.round(500), 1);
  // 标签
  drawHoldLabel(poleX + 16, topY - 20, "山顶 · 合影点", "#ffd166");
}

function drawHoldLabel(x, y, text, color) {
  ctx.save();
  ctx.font = font(13);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 18;
  ctx.fillStyle = "rgba(8, 12, 28, 0.84)";
  roundRectPath(Math.round(x - w / 2), Math.round(y - 11), Math.round(w), 22, 11);
  ctx.fill();
  ctx.globalAlpha = 0.6;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.fillText(text, Math.round(x), Math.round(y) + 0.5);
  ctx.restore();
}

function drawMedals(time) {
  for (const medal of game.medals) {
    if (medal.collected) continue;
    const x = Math.round(medal.x);
    const y = Math.round(medal.y + Math.sin(time * 3 + medal.x * 0.05) * 3);
    if (y < -40 || y > WORLD_H + 40) continue;
    ctx.fillStyle = "rgba(255, 209, 102, 0.16)";
    ctx.fillRect(x - 12, y - 12, 24, 24);
    ctx.fillStyle = "#b9781a";
    ctx.fillRect(x - 6, y - 8, 12, 16);
    ctx.fillRect(x - 8, y - 6, 16, 12);
    ctx.fillStyle = "#ffd166";
    ctx.fillRect(x - 6, y - 6, 12, 12);
    ctx.fillRect(x - 8, y - 4, 16, 8);
    ctx.fillStyle = "#fff3b0";
    ctx.fillRect(x - 4, y - 5, 4, 3);
    ctx.fillStyle = "#9c6210";
    ctx.fillRect(x - 1, y - 4, 2, 8);
    ctx.fillRect(x - 4, y - 1, 8, 2);
  }
}

const PACK_STYLE = {
  doubleJump: { glyph: "跳", label: "二段跳", main: "#5ce1e6", hi: "#b8f6f8", dark: "#1d6a78", glow: "rgba(92,225,230,0.16)" },
  longArm: { glyph: "臂", label: "长臂 · 站稳 0.3s", main: "#ffd166", hi: "#fff0b8", dark: "#8a5a12", glow: "rgba(255,209,102,0.16)" },
  slowFall: { glyph: "缓", label: "缓降", main: "#ff9bd2", hi: "#ffd0ea", dark: "#8a3a68", glow: "rgba(255,155,210,0.16)" },
};

function drawPacks(time) {
  for (const pack of game.packs) {
    if (pack.unlocked) continue;
    const style = PACK_STYLE[pack.skill];
    const x = Math.round(pack.x);
    const y = Math.round(pack.y + Math.sin(time * 2.5 + pack.x) * 3);
    // 光晕
    ctx.fillStyle = style.glow;
    ctx.fillRect(x - 16, y - 18, 32, 36);
    // 箱体
    ctx.fillStyle = style.dark;
    ctx.fillRect(x - 11, y - 13, 22, 26);
    ctx.fillStyle = style.main;
    ctx.fillRect(x - 9, y - 11, 18, 22);
    ctx.fillStyle = style.hi;
    ctx.fillRect(x - 9, y - 11, 18, 3);
    // 图标
    ctx.fillStyle = "#10162e";
    ctx.font = font(13);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(style.glyph, x, y + 1);
    // 标签
    drawHoldLabel(x, y - 28, style.label, style.hi);
    // 站稳进度条
    if (pack.requiresStill > 0 && pack.progress > 0 && pack.progress < pack.requiresStill) {
      const pct = pack.progress / pack.requiresStill;
      ctx.fillStyle = "#10162e";
      ctx.fillRect(x - 16, y + 17, 32, 6);
      ctx.fillStyle = "#ffd166";
      ctx.fillRect(x - 14, y + 19, Math.round(28 * pct), 2);
    }
  }
}

function drawReach(time) {
  if (game.state !== "playing") return;
  const p = game.player;
  if (p.mode === "pulling" || p.mode === "sliding" || p.mode === "hanging" || p.mode === "grabbing") return;
  const shoulder = game.aim.shoulder;
  const airborne = !p.grounded;
  const anyReach = game.holds.some((hold) => !hold.used && holdInReach(shoulder, hold, game.armLength));
  const alpha = anyReach ? 0.5 : airborne ? 0.36 : 0.16;
  ctx.save();
  ctx.translate(Math.round(shoulder.x), Math.round(shoulder.y));
  ctx.rotate(time * 0.25);
  ctx.strokeStyle = anyReach ? `rgba(255, 224, 102, ${alpha + 0.2})` : `rgba(92, 225, 230, ${alpha})`;
  ctx.lineWidth = anyReach ? 2.2 : 1.6;
  ctx.setLineDash([7, 9]);
  ctx.beginPath();
  ctx.arc(0, 0, game.armLength, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = `rgba(92, 225, 230, ${alpha + 0.12})`;
  ctx.beginPath();
  ctx.moveTo(-8, 0);
  ctx.lineTo(8, 0);
  ctx.moveTo(0, -8);
  ctx.lineTo(0, 8);
  ctx.stroke();
  ctx.restore();
}

function drawHolds(time) {
  const aim = game.aim;
  const shoulder = aim.shoulder;
  for (const hold of game.holds) {
    const x = Math.round(hold.x);
    const y = Math.round(hold.y);
    const inReach = !hold.used && holdInReach(shoulder, hold, game.armLength);
    const isTarget = aim.targetHold === hold;
    const isHoverOut = aim.hoverHold === hold && !inReach;
    const isPulling = aim.pullHold === hold;

    // 底座暗影
    ctx.fillStyle = "rgba(6, 9, 22, 0.5)";
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 4, 19, 17, 0, 0, Math.PI * 2);
    ctx.fill();

    // 岩点本体
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(hold.tilt);
    if (hold.used) {
      ctx.fillStyle = "#3b4566";
      ctx.strokeStyle = "#232b47";
    } else {
      const grad = ctx.createRadialGradient(-5, -6, 2, 0, 0, 20);
      grad.addColorStop(0, `hsl(${hold.hue} 95% 70%)`);
      grad.addColorStop(1, `hsl(${hold.hue} 82% 46%)`);
      ctx.fillStyle = grad;
      ctx.strokeStyle = "#0b1026";
    }
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, 17, 13.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = hold.used ? "#1a2138" : "rgba(12, 16, 34, 0.55)";
    ctx.beginPath();
    ctx.arc(-6, 1, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(6, 0, 2.4, 0, Math.PI * 2);
    ctx.fill();

    if (!hold.used) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
      ctx.beginPath();
      ctx.ellipse(-6, -6, 5, 2.6, -0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    if (hold.used && !isPulling) {
      ctx.strokeStyle = "rgba(142, 247, 196, 0.75)";
      ctx.lineWidth = 2.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x - 5, y);
      ctx.lineTo(x - 1, y + 4);
      ctx.lineTo(x + 6, y - 4);
      ctx.stroke();
    }

    if (isPulling) {
      const pulse = 1 + 0.12 * Math.sin(time * 22);
      ctx.strokeStyle = "#fff3c4";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, 26 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      // 判定 / 悬挂进度环
      let progress = 1;
      let label = "";
      if (game.grab && game.grab.hold === hold) {
        progress = clamp(game.grab.t / game.grab.dur, 0, 1);
        label = "抓握判定…";
      } else if (game.hang && game.hang.hold === hold) {
        progress = clamp(game.hang.t / game.hang.dur, 0, 1);
        label = "悬挂中…";
      } else if (game.pull && game.pull.hold === hold) {
        progress = clamp(game.pull.t / game.pull.dur, 0, 1);
        label = "拉上来!";
      }
      ctx.strokeStyle = "rgba(8, 12, 28, 0.8)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(x, y, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#ffd166";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.stroke();
      if (label) drawHoldLabel(x, y - 46, label, "#ffe9a8");
    } else if (isTarget) {
      const pulse = 1 + 0.08 * Math.sin(time * 10);
      ctx.strokeStyle = "rgba(255, 209, 102, 0.4)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(time * 1.6);
      ctx.beginPath();
      ctx.arc(0, 0, 32 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      ctx.setLineDash([]);
      ctx.strokeStyle = "#ffd166";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, 25 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      drawHoldLabel(x, y - 38, "点击抓住!", "#ffd166");
    } else if (inReach) {
      const pulse = 1 + 0.1 * Math.sin(time * 7 + hold.phase);
      ctx.strokeStyle = "rgba(92, 225, 230, 0.92)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 24 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(92, 225, 230, 0.3)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 29 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      drawHoldLabel(x, y - 38, "可抓", "#8ef3f6");
    } else if (isHoverOut) {
      ctx.strokeStyle = "rgba(255, 122, 122, 0.85)";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.arc(x, y, 23, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      drawHoldLabel(x, y - 38, "太远 · 臂长不够", "#ff9c9c");
    }
  }
}

// --- 渲染：角色与特效 ---
function drawPlayer(time) {
  const p = game.player;
  const x = Math.round(p.x);
  const y = Math.round(p.y);
  const shoulder = getShoulder(p);
  const sx = Math.round(shoulder.x);
  const sy = Math.round(shoulder.y);
  const aim = game.aim;

  let handX;
  let handY;
  let handTaut = false;
  const activeHold = game.grab ? game.grab.hold : game.hang ? game.hang.hold : game.pull ? game.pull.hold : null;
  if (activeHold) {
    if (p.mode === "grabbing" && game.grab) {
      const k = easeOutCubic(clamp(game.grab.t / (game.grab.dur * 0.85), 0, 1));
      handX = lerp(aim.hand.x, activeHold.x, k);
      handY = lerp(aim.hand.y, activeHold.y, k);
    } else {
      handX = activeHold.x;
      handY = activeHold.y;
    }
  } else if (p.mode === "sliding") {
    handX = sx + 12 * p.facing;
    handY = sy + 14;
  } else {
    handX = aim.hand.x;
    handY = aim.hand.y;
    handTaut = aim.hand.taut;
    if (game.armSnap > 0) {
      const k = game.armSnap / 0.18;
      handX = lerp(handX, sx, k * 0.55);
      handY = lerp(handY, sy, k * 0.55);
    }
  }
  handX = Math.round(handX);
  handY = Math.round(handY);

  const sliding = p.mode === "sliding";
  ctx.save();
  if (sliding) ctx.globalAlpha = 0.55 + 0.35 * Math.sin(time * 40);

  // 伸长手臂（画在身体后面）
  drawReachArm(ctx, sx, sy, handX, handY, handTaut);

  // 选择像素帧
  let key;
  if (sliding) key = "slip";
  else if (p.mode === "grabbing" || p.mode === "hanging" || p.mode === "pulling") key = "hang";
  else if (game.state === "over" && game.completed) key = Math.floor(time * 6) % 2 ? "win0" : "win1";
  else if (!p.grounded) key = "jump";
  else if (Math.abs(p.vx) > 30) key = Math.floor(p.runPhase) % 2 ? "walk1" : "walk0";
  else key = Math.floor(time * 1.6) % 4 === 0 ? "idle1" : "idle0";

  drawTrae(ctx, key, x, y, p.facing || 1);
  ctx.restore();
}

function drawCursor() {
  if (game.state !== "playing") return;
  const aim = game.aim;
  const c = aim.cursor;
  const cx = Math.round(c.x);
  const cy = Math.round(c.y);
  const isTarget = Boolean(aim.targetHold);
  const isOut = Boolean(aim.hoverHold) && !isTarget;
  const color = isTarget ? "#ffd166" : isOut ? "#ff8a8a" : "rgba(232, 240, 255, 0.85)";

  // 手臂被臂长拉满时，用虚线指向光标想去的方向
  if (aim.hand.taut && game.player.mode === "normal") {
    ctx.save();
    ctx.strokeStyle = "rgba(255, 180, 143, 0.45)";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 7]);
    ctx.beginPath();
    ctx.moveTo(Math.round(aim.hand.x), Math.round(aim.hand.y));
    ctx.lineTo(cx, cy);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = "rgba(8, 12, 28, 0.7)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-17, 0);
  ctx.lineTo(-7, 0);
  ctx.moveTo(7, 0);
  ctx.lineTo(17, 0);
  ctx.moveTo(0, -17);
  ctx.lineTo(0, -7);
  ctx.moveTo(0, 7);
  ctx.lineTo(0, 17);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillRect(-2, -2, 4, 4);
  ctx.restore();
}

function drawTrail() {
  for (const t of game.trail) {
    const k = clamp(t.life / t.maxLife, 0, 1);
    ctx.globalAlpha = k * 0.35;
    ctx.fillStyle = "#5ce1e6";
    ctx.beginPath();
    ctx.arc(Math.round(t.x), Math.round(t.y - 24), 16 * k + 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawParticles() {
  for (const pt of game.particles) {
    const k = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.globalAlpha = k;
    ctx.fillStyle = pt.color;
    const size = Math.max(1, Math.round(pt.size * (0.5 + k * 0.5)));
    ctx.fillRect(Math.round(pt.x - size / 2), Math.round(pt.y - size / 2), size, size);
  }
  ctx.globalAlpha = 1;
}

function drawFloaters() {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = font(17);
  for (const f of game.floaters) {
    const k = clamp(f.life / f.maxLife, 0, 1);
    ctx.globalAlpha = Math.min(1, k * 1.6);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(8, 12, 28, 0.85)";
    ctx.strokeText(f.text, Math.round(f.x), Math.round(f.y));
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, Math.round(f.x), Math.round(f.y));
  }
  ctx.restore();
}

function drawScreenFx() {
  if (game.failFlash > 0) {
    const a = game.failFlash * 0.4;
    const grad = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, W * 0.62);
    grad.addColorStop(0, "rgba(255, 60, 70, 0)");
    grad.addColorStop(1, `rgba(255, 60, 70, ${a})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }
  if (game.finishFlash > 0) {
    ctx.fillStyle = `rgba(255, 244, 214, ${game.finishFlash * 0.45})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawGauge() {
  if (game.state === "ready") return;
  const gx = 944;
  const top = 100;
  const bottom = 452;
  const mapY = (worldY) => Math.round(top + ((LEVEL.start.y - worldY) / (LEVEL.start.y - LEVEL.finish.y)) * (bottom - top));
  ctx.fillStyle = "rgba(8, 12, 30, 0.6)";
  ctx.fillRect(gx - 4, top - 12, 10, bottom - top + 24);
  ctx.fillStyle = "rgba(126, 150, 220, 0.35)";
  ctx.fillRect(gx - 1, top, 4, bottom - top);
  for (let i = 1; i < LEVEL.checkpoints.length; i += 1) {
    const ty = mapY(LEVEL.checkpoints[i].y);
    ctx.fillStyle = game.checkpointIndex >= i ? "#8ef7c4" : "#7c8bb8";
    ctx.fillRect(gx - 5, ty - 1, 12, 3);
  }
  ctx.fillStyle = "#ffd166";
  ctx.fillRect(gx - 5, top - 10, 12, 4);
  const py = mapY(clamp(game.player.y, LEVEL.finish.y, LEVEL.start.y));
  ctx.fillStyle = "#5ce1e6";
  ctx.fillRect(gx - 7, py - 3, 16, 6);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(gx - 2, py - 1, 6, 2);
}

function render(time) {
  ctx.imageSmoothingEnabled = false;
  ctx.save();
  if (game.shake > 0) {
    const s = game.shake * 18;
    ctx.translate(Math.round((game.rng() - 0.5) * s), Math.round((game.rng() - 0.5) * s));
  }
  drawBackground(time);

  ctx.save();
  ctx.translate(-Math.round(cam.x), -Math.round(cam.y));
  drawDecor();
  for (const plat of LEVEL.platforms) drawPlatform(plat);
  drawSummit(time);
  drawFlags(time);
  drawMedals(time);
  drawPacks(time);
  drawReach(time);
  drawHolds(time);
  drawTrail();
  drawPlayer(time);
  drawCursor();
  drawParticles();
  drawFloaters();
  ctx.restore();

  drawGauge();
  drawScreenFx();
  ctx.restore();
}

// --- 启动 ---
resetRun();
game.state = "ready";
showOverlay("ready");
updateCamera(0, true);
updateAim();
syncHud();
layout();

ui.button.addEventListener("click", () => {
  if (game.state !== "playing") startRun();
});

ui.overlay.addEventListener("pointerdown", (event) => {
  if (event.target === ui.button) return;
  if (event.target === ui.overlay && game.state !== "playing") startRun();
});

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const touch = coarsePointer || input.isTouchMode();
  if (stage.classList.contains("is-touch") !== touch) stage.classList.toggle("is-touch", touch);
  update(dt);
  render(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
