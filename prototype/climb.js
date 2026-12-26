/**
 * climb.js — 「Trae 攀岩」双人合体手感原型（独立预览页，不改 src/main.js）
 *
 * P1 键盘控腿：←/→ 移动，空格跳跃（跳得矮，够不到高台）
 * P2 鼠标控手：瞄准岩点，进范围亮圈，点击抓住并把身体拉上去（臂长有限）
 * 核心节奏：跳起 → 抓握窗口 → 拉上去；没抓住滑回最近检查点（扣 3 秒）
 */
import { clamp, lerp, mulberry32 } from "../src/core.js";
import {
  ARM_LENGTH,
  SPEED_TARGET,
  easeOutCubic,
  easeInOutCubic,
  formatElapsed,
  computeHand,
  holdInReach,
  nearestHold,
  pickTargetHold,
  aabbOverlap,
  computeMedals,
} from "./climb-core.js";
import { createClimbInput } from "./climb-input.js";

// --- 画布与物理常量 ---
const W = 960;
const H = 600;
const WORLD_W = 3100;
const WORLD_H = 1400;

const GRAVITY = 1600;
const RUN_SPEED = 270;
const RUN_ACCEL = 2600;
const AIR_ACCEL = 1700;
const GROUND_FRICTION = 2800;
const JUMP_V = 540; // 起跳高度约 91px：够不到 200px 以上的岩壁台阶
const JUMP_CUT = 230; // 提前松开空格可以收矮跳
const COYOTE_TIME = 0.09;
const JUMP_BUFFER = 0.11;
const MAX_FALL_SPEED = 1150;

const PLAYER_HALF_W = 14;
const PLAYER_HEIGHT = 46;
const SHOULDER_Y = 38;
const KILL_Y = 1372;
const PENALTY_SECONDS = 3;
const PULL_DURATION = 0.36;
const SLIDE_MIN = 0.45;
const SLIDE_MAX = 0.85;

const FONT_STACK = "'Noto Sans CJK SC', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif";

function font(size, weight = "bold") {
  return `${weight} ${size}px ${FONT_STACK}`;
}

// --- 关卡：一段完整山路（三段结构先占位）---
const LEVEL = {
  start: { x: 140, y: 1300 },
  platforms: [
    // 第一段 · 山脚跑跳
    { x: 0, y: 1300, w: 900, h: 100, tone: "ground" },
    { x: 1010, y: 1300, w: 220, h: 100, tone: "ground" },
    { x: 1230, y: 1240, w: 210, h: 160, tone: "ground" },
    { x: 1570, y: 1240, w: 210, h: 160, tone: "ground" },
    // 第二段 · 岩壁抓握（三层窄岩台，必须跳起 + 抓握）
    { x: 1795, y: 1030, w: 155, h: 34, tone: "ledge" },
    { x: 1960, y: 810, w: 155, h: 34, tone: "ledge" },
    { x: 2125, y: 590, w: 205, h: 34, tone: "ledge" },
    // 第三段 · 冲顶终点
    { x: 2430, y: 550, w: 170, h: 40, tone: "ledge" },
    { x: 2695, y: 510, w: 405, h: 120, tone: "summit" },
  ],
  holds: [
    { id: "A", x: 1789, y: 1008, hue: 22, landing: { x: 1832, y: 1030 } },
    { id: "B", x: 1954, y: 788, hue: 168, landing: { x: 1997, y: 810 } },
    { id: "C", x: 2119, y: 568, hue: 46, landing: { x: 2162, y: 590 } },
  ],
  checkpoint: { x: 2170, y: 590, respawn: { x: 2150, y: 590 }, holdIndex: 3, halfWidth: 44 },
  finish: { x: 2900, y: 510, halfWidth: 46 },
};

// --- DOM ---
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const ui = {
  timer: document.getElementById("hud-timer"),
  falls: document.getElementById("hud-falls"),
  sound: document.getElementById("hud-sound"),
  stagePills: Array.from(document.querySelectorAll("#stage-pills .stage-pill")),
  hudMedals: Array.from(document.querySelectorAll("#hud-medals .medal-slot")),
  overlay: document.getElementById("overlay"),
  eyebrow: document.getElementById("overlay-eyebrow"),
  title: document.getElementById("overlay-title"),
  desc: document.getElementById("overlay-desc"),
  controls: document.getElementById("overlay-controls"),
  medals: document.getElementById("overlay-medals"),
  stats: document.getElementById("overlay-stats"),
  hint: document.getElementById("overlay-hint"),
  button: document.getElementById("start-btn"),
  overlayMedals: Array.from(document.querySelectorAll("#overlay-medals .medal-item")),
};

const input = createClimbInput(canvas, W, H);
input.bindButton(document.getElementById("touch-left"), "left");
input.bindButton(document.getElementById("touch-right"), "right");
input.bindButton(document.getElementById("touch-jump"), "jump");

// --- 高 DPI 适配 ---
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
resize();
window.addEventListener("resize", resize);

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
  land: () => tone({ freq: 150, endFreq: 78, dur: 0.09, type: "triangle", vol: 0.06 }),
  grab: () => {
    tone({ freq: 520, endFreq: 820, dur: 0.1, type: "triangle", vol: 0.06 });
    tone({ freq: 780, endFreq: 1080, dur: 0.12, type: "triangle", vol: 0.05, delay: 0.07 });
  },
  whiff: () => tone({ freq: 190, endFreq: 90, dur: 0.12, type: "sawtooth", vol: 0.03 }),
  fail: () => {
    tone({ freq: 260, endFreq: 70, dur: 0.3, type: "square", vol: 0.055 });
    tone({ freq: 130, endFreq: 55, dur: 0.34, type: "triangle", vol: 0.06, delay: 0.04 });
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
};

function toggleMute() {
  muted = !muted;
  ui.sound.textContent = muted ? "声音 关" : "声音 开";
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
    mode: "normal", // normal | pulling | sliding
    coyote: COYOTE_TIME,
    jumpBuffer: 0,
    runPhase: 0,
    squash: 0,
  };
}

const game = {
  state: "ready", // ready | playing | over
  time: 0,
  elapsed: 0,
  falls: 0,
  whiffs: 0,
  grabs: 0,
  stage: 0,
  checkpointActive: false,
  checkpoint: { x: LEVEL.start.x, y: LEVEL.start.y, holdIndex: 0 },
  player: createPlayer(),
  holds: LEVEL.holds.map((hold, index) => ({
    ...hold,
    used: false,
    tilt: -0.35 + index * 0.36,
    phase: index * 1.9,
  })),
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
  medalResults: computeMedals({}),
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
window.__traeClimb = { game, cam, LEVEL, W, H, ARM_LENGTH };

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
      size: 2 + game.rng() * 3,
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
      size: 2.5 + game.rng() * 2.5,
      color: "rgba(170, 190, 235, 0.55)",
      gravity: -10,
    });
  }
}

function addFloater(text, x, y, color) {
  // 同一位置的旧飘字让位，避免「抓住 / 上来了 / 检查点」叠在一起
  game.floaters = game.floaters.filter((f) => Math.hypot(f.x - x, f.y - y) > 70);
  game.floaters.push({ text, x, y, life: 0.95, maxLife: 0.95, color });
}

// --- 流程控制 ---
function startRun() {
  ensureAudio();
  game.state = "playing";
  game.elapsed = 0;
  game.falls = 0;
  game.whiffs = 0;
  game.grabs = 0;
  game.stage = 0;
  game.checkpointActive = false;
  game.checkpoint = { x: LEVEL.start.x, y: LEVEL.start.y, holdIndex: 0 };
  game.player = createPlayer();
  for (const hold of game.holds) hold.used = false;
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
  game.medalResults = computeMedals({});
  input.flushAll();
  ui.overlay.hidden = true;
  canvas.style.cursor = "none";
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  updateCamera(0, true);
  updateAim();
  syncHud();
  sfx.start();
}

function finishRun() {
  game.state = "over";
  game.pull = null;
  const p = game.player;
  p.vx = 0;
  p.vy = 0;
  game.medalResults = computeMedals({
    finished: true,
    falls: game.falls,
    whiffs: game.whiffs,
    elapsed: game.elapsed,
  });
  game.finishFlash = 1;
  game.shake = Math.max(game.shake, 0.4);
  burst(LEVEL.finish.x, LEVEL.finish.y - 70, 46, 34, 260);
  burst(LEVEL.finish.x, LEVEL.finish.y - 70, 168, 22, 220);
  sfx.finish();
  input.flushAll();
  syncMedals();
  showOverlay("over");
}

function fail() {
  const p = game.player;
  if (p.mode === "sliding") return;
  game.falls += 1;
  game.elapsed += PENALTY_SECONDS;
  game.penaltyPulse = 1;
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
    Math.min(fromY, cam.y + H - 150) - 34,
    "#ff8b8b",
  );
  sfx.fail();
  ui.falls.textContent = String(game.falls);
}

function showOverlay(kind) {
  ui.overlay.hidden = false;
  canvas.style.cursor = "default";
  if (kind === "over") {
    ui.eyebrow.textContent = "登顶成功 · 手感原型";
    ui.title.textContent = "登顶成功!";
    ui.desc.textContent = `用时 ${formatElapsed(game.elapsed)}（已含滑落罚时 +${PENALTY_SECONDS} 秒 × ${game.falls}）· 抓握 ${game.grabs} 次`;
    ui.controls.hidden = true;
    ui.medals.hidden = false;
    ui.stats.hidden = false;
    ui.stats.textContent = `滑落 ${game.falls} 次 · 抓空/够不到 ${game.whiffs} 次 · 抓握 ${game.grabs} 次 · 极速门槛 ${SPEED_TARGET} 秒`;
    ui.hint.textContent = "空格 / 回车 / 点击按钮 再来一次 · R 重开 · M 静音";
    ui.button.textContent = "再爬一次";
  } else {
    ui.eyebrow.textContent = "TRAE x GameJam 2026 · 手感原型（独立预览页）";
    ui.title.textContent = "Trae 攀岩 · 双人合体";
    ui.desc.textContent =
      "P1 用键盘控腿跑跳，P2 用鼠标控手抓握：跳起 → 岩点亮圈 → 点击抓住 → 把身体拉上去。没抓住会滑回最近检查点并 +3 秒。";
    ui.controls.hidden = false;
    ui.medals.hidden = true;
    ui.stats.hidden = true;
    ui.hint.textContent = "空格 / 回车 / 点击按钮开始 · R 重开 · M 静音";
    ui.button.textContent = "开始攀登";
  }
}

// --- 更新：相机 / 瞄准 ---
function updateCamera(dt, snap = false) {
  const p = game.player;
  const lookX = p.mode === "normal" ? clamp(p.vx * 0.16, -70, 70) : 0;
  const tx = clamp(p.x - W * 0.42 + lookX, 0, WORLD_W - W);
  // 垂直相机：落地 / 拉拽 / 滑回时跟随；普通跳跃期间锁定锚点，
  // 这样岩点在屏幕上不会随跳跃漂移，P2 可以提前把鼠标放在岩点上等亮圈。
  if (p.mode === "normal" && !p.grounded) {
    if (p.y > game.camAnchorY + 150) game.camAnchorY = p.y - 150;
    else if (p.y < game.camAnchorY - 150) game.camAnchorY = p.y + 150;
  } else {
    game.camAnchorY = p.y;
  }
  const ty = clamp(game.camAnchorY - H * 0.66, 0, WORLD_H - H);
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
  aim.targetHold = normal ? pickTargetHold(game.holds, shoulder, cursor, ARM_LENGTH) : null;
  aim.hoverHold = normal ? nearestHold(game.holds, cursor) : null;
  aim.hand = computeHand(shoulder, cursor, ARM_LENGTH);
  aim.pullHold = game.pull ? game.pull.hold : null;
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

function moveAndCollide(dt) {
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
  p.y += p.vy * dt;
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

  // 松开空格提前收力：点按小跳，按住满跳
  if (!input.jumpHeld() && p.vy < -JUMP_CUT) p.vy = -JUMP_CUT;

  p.vy = Math.min(p.vy + GRAVITY * dt, MAX_FALL_SPEED);

  const wasGrounded = p.grounded;
  const impact = p.vy;
  moveAndCollide(dt);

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
  p.mode = "pulling";
  p.grounded = false;
  p.vx = 0;
  p.vy = 0;
  p.squash = -0.2;
  p.facing = 1;
  hold.used = true;
  game.grabs += 1;
  game.armSnap = 0;
  game.pull = {
    hold,
    t: 0,
    dur: PULL_DURATION,
    fromX: p.x,
    fromY: p.y,
    hangX: hold.x + 4,
    hangY: hold.y + 42,
    toX: hold.landing.x,
    toY: hold.landing.y,
  };
  game.shake = Math.max(game.shake, 0.2);
  burst(hold.x, hold.y, hold.hue, 14, 170);
  addFloater("抓住!", hold.x, hold.y - 34, "#ffd166");
  sfx.grab();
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
  if (k < 0.42) {
    const a = easeOutCubic(k / 0.42);
    p.x = lerp(pull.fromX, pull.hangX, a);
    p.y = lerp(pull.fromY, pull.hangY, a);
  } else {
    const b = easeInOutCubic((k - 0.42) / 0.58);
    p.x = lerp(pull.hangX, pull.toX, b);
    p.y = lerp(pull.hangY, pull.toY, b);
  }
  if (k >= 1) {
    p.x = pull.toX;
    p.y = pull.toY;
    p.mode = "normal";
    p.grounded = true;
    p.vx = 0;
    p.vy = 0;
    p.facing = 1;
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

function handleClick() {
  const aim = game.aim;
  if (aim.targetHold) {
    startGrab(aim.targetHold);
    return;
  }
  game.whiffs += 1;
  game.armSnap = 0.18;
  const hover = aim.hoverHold;
  if (hover) {
    addFloater("够不到 · 臂长有限", hover.x, hover.y - 42, "#ff9c9c");
    burst(hover.x, hover.y, 0, 4, 70);
  } else {
    addFloater("抓空", aim.cursor.x, aim.cursor.y - 28, "#ffd166");
  }
  sfx.whiff();
}

function checkProgress() {
  const p = game.player;
  if (p.mode !== "normal" || !p.grounded) return;

  const cp = LEVEL.checkpoint;
  if (
    !game.checkpointActive &&
    Math.abs(p.x - cp.x) < cp.halfWidth &&
    Math.abs(p.y - cp.y) < 10
  ) {
    game.checkpointActive = true;
    game.checkpoint = { x: cp.respawn.x, y: cp.respawn.y, holdIndex: cp.holdIndex };
    burst(cp.x, cp.y - 52, 150, 20, 210);
    addFloater("检查点已激活!", cp.x, cp.y - 132, "#8ef7c4");
    game.shake = Math.max(game.shake, 0.25);
    sfx.checkpoint();
  }

  const fin = LEVEL.finish;
  if (Math.abs(p.x - fin.x) < fin.halfWidth && Math.abs(p.y - fin.y) < 10) {
    finishRun();
  }
}

function updateStage() {
  let stage = 0;
  if (game.checkpointActive) stage = 2;
  else if (game.holds.some((hold) => hold.used) || game.player.y < 1090) stage = 1;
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

  if (game.state === "ready") {
    updateFx(dt);
    updateCamera(dt);
    updateAim();
    if (input.consumeConfirm()) startRun();
    return;
  }

  if (game.state === "over") {
    updateFx(dt);
    updateCamera(dt);
    updateAim();
    if (input.consumeConfirm()) startRun();
    return;
  }

  // playing
  game.elapsed += dt;
  const p = game.player;
  if (p.mode === "sliding") updateSlide(dt);
  else if (p.mode === "pulling") updatePull(dt);
  else updatePlayerNormal(dt);

  updateCamera(dt);
  updateAim();
  input.consumeConfirm(); // 游玩中丢弃「确认键」，避免空格跳跃残留到结算面板

  if (input.consumeClick() && p.mode === "normal" && game.state === "playing") {
    handleClick();
  }
  checkProgress();
  updateStage();
  updateFx(dt);
  syncTimer();
}

// --- HUD ---
let lastTimerText = "";

function syncTimer() {
  const text = formatElapsed(game.elapsed);
  if (text !== lastTimerText) {
    lastTimerText = text;
    ui.timer.textContent = text;
  }
  ui.timer.classList.toggle("is-penalty", game.penaltyPulse > 0);
}

function syncStage() {
  for (const pill of ui.stagePills) {
    const index = Number(pill.dataset.stage);
    pill.classList.toggle("is-active", index === game.stage);
    pill.classList.toggle("is-done", index < game.stage);
  }
}

function syncMedals() {
  ui.hudMedals.forEach((el, index) => {
    el.classList.toggle("is-earned", Boolean(game.medalResults[index]?.earned));
  });
  ui.overlayMedals.forEach((el, index) => {
    const result = game.medalResults[index];
    el.classList.toggle("is-earned", Boolean(result?.earned));
    const name = el.querySelector(".medal-name");
    const desc = el.querySelector(".medal-desc");
    if (name && result) name.textContent = result.label;
    if (desc && result) desc.textContent = result.desc;
  });
}

function syncHud() {
  ui.falls.textContent = String(game.falls);
  lastTimerText = "";
  syncTimer();
  syncStage();
  syncMedals();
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
  const offset = cam.x * factor;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-10, H + 10);
  for (let sx = -10; sx <= W + 10; sx += 20) {
    const wx = sx + offset;
    const h =
      Math.sin(wx * freq + seed) * amp +
      Math.sin(wx * freq * 2.37 + seed * 1.9) * amp * 0.42 +
      Math.sin(wx * freq * 0.53 + seed * 0.7) * amp * 0.55;
    ctx.lineTo(sx, baseY - Math.abs(h) * 0.9 - 10);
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
    const x = (((star.x - cam.x * 0.04) % W) + W) % W;
    const alpha = 0.2 + 0.55 * (0.5 + 0.5 * Math.sin(time * 1.6 + star.phase));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#dfe9ff";
    ctx.beginPath();
    ctx.arc(x, star.y, star.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 月亮
  const mx = W * 0.78;
  const my = H * 0.17;
  const moonGlow = ctx.createRadialGradient(mx, my, 8, mx, my, 120);
  moonGlow.addColorStop(0, "rgba(255, 240, 200, 0.35)");
  moonGlow.addColorStop(1, "rgba(255, 240, 200, 0)");
  ctx.fillStyle = moonGlow;
  ctx.beginPath();
  ctx.arc(mx, my, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffeec2";
  ctx.beginPath();
  ctx.arc(mx, my, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(220, 196, 150, 0.35)";
  ctx.beginPath();
  ctx.arc(mx - 10, my - 6, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(mx + 12, my + 9, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(mx + 4, my - 15, 4, 0, Math.PI * 2);
  ctx.fill();

  // 远山三层视差
  const horizon = H * 0.62 + (800 - cam.y) * 0.12;
  drawRidge(0.1, horizon + 40, 92, 0.0022, 1.7, "#1a2350");
  drawRidge(0.22, horizon + 100, 118, 0.0031, 4.2, "#141c40");
  drawRidge(0.36, horizon + 160, 86, 0.0048, 8.9, "#0f1634");

  // 底部薄雾
  const fog = ctx.createLinearGradient(0, H - 170, 0, H);
  fog.addColorStop(0, "rgba(60, 74, 140, 0)");
  fog.addColorStop(1, "rgba(60, 74, 140, 0.28)");
  ctx.fillStyle = fog;
  ctx.fillRect(0, H - 170, W, 170);
}

// --- 渲染：世界装饰 ---
function drawSign(x, groundY, text) {
  ctx.save();
  ctx.font = font(14);
  const textW = ctx.measureText(text).width;
  const boardW = textW + 26;
  const boardH = 28;
  const boardX = x;
  const boardY = groundY - 90;
  // 木桩
  ctx.fillStyle = "#2c3658";
  roundRectPath(boardX + boardW / 2 - 3, boardY + boardH - 2, 6, 64, 3);
  ctx.fill();
  // 木牌
  ctx.fillStyle = "rgba(16, 22, 48, 0.92)";
  roundRectPath(boardX, boardY, boardW, boardH, 8);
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
  // 攀岩段后方的岩壁剪影
  ctx.fillStyle = "#0b1128";
  ctx.beginPath();
  ctx.moveTo(1750, WORLD_H);
  ctx.lineTo(1790, 1000);
  ctx.lineTo(1930, 1000);
  ctx.lineTo(1955, 780);
  ctx.lineTo(2105, 780);
  ctx.lineTo(2120, 560);
  ctx.lineTo(2350, 560);
  ctx.lineTo(2440, WORLD_H);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(120, 145, 210, 0.12)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 7; i += 1) {
    const x = 1830 + i * 78;
    ctx.beginPath();
    ctx.moveTo(x, 1040 - (i % 3) * 60);
    ctx.lineTo(x - 26, 1320 - (i % 2) * 80);
    ctx.stroke();
  }

  // 三段路牌（占位）
  drawSign(64, 1300, "① 山脚跑跳");
  drawSign(1588, 1240, "② 岩壁抓握");
  drawSign(2256, 590, "③ 冲顶");
}

// --- 渲染：平台 / 旗帜 / 岩点 ---
function drawPlatform(plat) {
  const { x, y, w, h } = plat;
  const body = ctx.createLinearGradient(0, y, 0, y + h);
  body.addColorStop(0, "#232c4e");
  body.addColorStop(1, "#10162e");
  ctx.fillStyle = body;
  roundRectPath(x, y, w, h, 7);
  ctx.fill();
  ctx.fillStyle = "rgba(5, 8, 20, 0.55)";
  ctx.fillRect(x + 5, y + h - 6, w - 10, 6);

  const topColor = plat.tone === "summit" ? "#dbe8ff" : plat.tone === "ledge" ? "#8b9cc4" : "#3f8f78";
  const topLight = plat.tone === "summit" ? "#ffffff" : plat.tone === "ledge" ? "#c3d1ee" : "#66c79b";
  ctx.fillStyle = topColor;
  roundRectPath(x, y - 3, w, 12, 6);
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
      const seed = Math.abs(Math.sin(tx * 0.53));
      ctx.beginPath();
      ctx.ellipse(tx, y + 22 + seed * (h - 30), 5 + seed * 4, 2.5 + seed * 2, 0.2, 0, Math.PI * 2);
      ctx.fill();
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
  const poleH = opts.kind === "finish" ? 84 : 66;
  const w = opts.kind === "finish" ? 62 : 50;
  const h = opts.kind === "finish" ? 38 : 30;
  const top = y - poleH + 2;

  if (opts.active) {
    const glow = ctx.createRadialGradient(x + w * 0.4, top + h * 0.5, 4, x + w * 0.4, top + h * 0.5, 86);
    const hue = opts.kind === "finish" ? "255, 209, 102" : "125, 255, 192";
    glow.addColorStop(0, `rgba(${hue}, 0.3)`);
    glow.addColorStop(1, `rgba(${hue}, 0)`);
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
  ctx.fillStyle = opts.kind === "finish" ? "#ffd166" : opts.active ? "#7dffc0" : "#93a4cc";
  ctx.beginPath();
  ctx.arc(x, y - poleH - 4, 5, 0, Math.PI * 2);
  ctx.fill();

  // 旗面
  bannerPath(x, top, w, h, time);
  if (opts.kind === "finish") {
    ctx.fillStyle = "#f6f2e6";
    ctx.fill();
    ctx.save();
    ctx.clip();
    const cell = w / 4;
    ctx.fillStyle = "#e5484d";
    for (let cx = 0; cx < 4; cx += 1) {
      for (let cy = 0; cy < 2; cy += 1) {
        if ((cx + cy) % 2 === 0) {
          ctx.fillRect(x + 2 + cx * cell, top + cy * (h / 2), cell, h / 2 + 8);
        }
      }
    }
    ctx.restore();
    bannerPath(x, top, w, h, time);
    ctx.strokeStyle = "#101731";
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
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
  }

  // 标签
  ctx.font = font(12);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const labelY = y - poleH - 18;
  const tw = ctx.measureText(opts.label).width;
  ctx.fillStyle = "rgba(8, 12, 28, 0.78)";
  roundRectPath(x - tw / 2 - 9, labelY - 14, tw + 18, 20, 10);
  ctx.fill();
  ctx.fillStyle = opts.kind === "finish" ? "#ffd166" : opts.active ? "#8ef7c4" : "#b9c6ea";
  ctx.fillText(opts.label, x, labelY);
  ctx.restore();
}

function drawFlags(time) {
  drawFlagPole(LEVEL.checkpoint.x, LEVEL.checkpoint.y, time, {
    active: game.checkpointActive,
    kind: "checkpoint",
    label: game.checkpointActive ? "检查点 已激活" : "检查点",
  });
  drawFlagPole(LEVEL.finish.x, LEVEL.finish.y, time, {
    active: true,
    kind: "finish",
    label: "终点",
  });
}

function drawReach(time) {
  if (game.state !== "playing") return;
  const p = game.player;
  if (p.mode === "pulling" || p.mode === "sliding") return;
  const shoulder = game.aim.shoulder;
  const airborne = !p.grounded;
  const alpha = airborne ? 0.36 : 0.16;
  ctx.save();
  ctx.translate(shoulder.x, shoulder.y);
  ctx.rotate(time * 0.25);
  ctx.strokeStyle = `rgba(92, 225, 230, ${alpha})`;
  ctx.lineWidth = 1.6;
  ctx.setLineDash([7, 9]);
  ctx.beginPath();
  ctx.arc(0, 0, ARM_LENGTH, 0, Math.PI * 2);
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

function drawHoldLabel(x, y, text, color) {
  ctx.save();
  ctx.font = font(13);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 18;
  ctx.fillStyle = "rgba(8, 12, 28, 0.84)";
  roundRectPath(x - w / 2, y - 11, w, 22, 11);
  ctx.fill();
  ctx.globalAlpha = 0.6;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

function drawHolds(time) {
  const aim = game.aim;
  const shoulder = aim.shoulder;
  for (const hold of game.holds) {
    const { x, y } = hold;
    const inReach = !hold.used && holdInReach(shoulder, hold, ARM_LENGTH);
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
function armElbow(sx, sy, hx, hy) {
  const mx = (sx + hx) / 2;
  const my = (sy + hy) / 2;
  const dx = hx - sx;
  const dy = hy - sy;
  const len = Math.hypot(dx, dy) || 1;
  let nx = -dy / len;
  let ny = dx / len;
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  const bend = Math.min(18, len * 0.22);
  return { x: mx + nx * bend, y: my + ny * bend };
}

function drawLeg(hipX, hipY, footX, footY) {
  ctx.lineCap = "round";
  ctx.strokeStyle = "#0b1026";
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(footX, footY);
  ctx.stroke();
  ctx.strokeStyle = "#cfd8ee";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(footX, footY);
  ctx.stroke();
  ctx.fillStyle = "#0b1026";
  ctx.beginPath();
  ctx.arc(footX, footY, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#5ce1e6";
  ctx.beginPath();
  ctx.arc(footX, footY, 4.6, 0, Math.PI * 2);
  ctx.fill();
}

function drawPlayer(time) {
  const p = game.player;
  const x = p.x;
  const y = p.y;
  const shoulder = getShoulder(p);
  const aim = game.aim;

  let handX;
  let handY;
  let handTaut = false;
  if (p.mode === "pulling" && game.pull) {
    handX = game.pull.hold.x;
    handY = game.pull.hold.y;
  } else if (p.mode === "sliding") {
    handX = shoulder.x + 10 * p.facing;
    handY = shoulder.y + 10;
  } else {
    handX = aim.hand.x;
    handY = aim.hand.y;
    handTaut = aim.hand.taut;
    if (game.armSnap > 0) {
      const k = game.armSnap / 0.18;
      handX = lerp(handX, shoulder.x, k * 0.55);
      handY = lerp(handY, shoulder.y, k * 0.55);
    }
  }

  const sliding = p.mode === "sliding";
  ctx.save();
  if (sliding) ctx.globalAlpha = 0.55 + 0.35 * Math.sin(time * 40);

  // 手臂（画在身体后面）
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const elbow = armElbow(shoulder.x, shoulder.y, handX, handY);
  ctx.strokeStyle = "#0b1026";
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(shoulder.x, shoulder.y);
  ctx.quadraticCurveTo(elbow.x, elbow.y, handX, handY);
  ctx.stroke();
  ctx.strokeStyle = handTaut ? "#ffb48f" : "#f4efe2";
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(shoulder.x, shoulder.y);
  ctx.quadraticCurveTo(elbow.x, elbow.y, handX, handY);
  ctx.stroke();

  // 拉拽时身体朝岩点倾斜
  let tilt = 0;
  if (p.mode === "pulling" && game.pull) {
    tilt = clamp((game.pull.hold.x - x) / 140, -0.22, 0.22);
  }
  ctx.translate(x, y);
  ctx.rotate(tilt);

  // 腿
  let footA = { x: -8, y: 0 };
  let footB = { x: 8, y: 0 };
  if (p.mode === "pulling") {
    footA = { x: -9, y: -4 + Math.sin(time * 26) * 2 };
    footB = { x: 9, y: -8 + Math.cos(time * 26) * 2 };
  } else if (sliding) {
    footA = { x: -10, y: -8 };
    footB = { x: 10, y: -6 };
  } else if (!p.grounded) {
    const rising = p.vy < 0;
    footA = { x: -10, y: rising ? -4 : -2 };
    footB = { x: 11, y: rising ? -12 : -8 };
  } else if (Math.abs(p.vx) > 30) {
    const swing = Math.sin(p.runPhase);
    const liftA = Math.max(0, Math.cos(p.runPhase));
    const liftB = Math.max(0, -Math.cos(p.runPhase));
    footA = { x: -7 + swing * 11, y: -liftA * 6 };
    footB = { x: 7 - swing * 11, y: -liftB * 6 };
  }
  drawLeg(-6, -13, footA.x, footA.y);
  drawLeg(6, -13, footB.x, footB.y);

  // 身体（带起跳 / 落地挤压拉伸）
  const squash = p.squash || 0;
  const bodyH = 38 * (1 - squash * 0.18);
  const bodyW = 32 * (1 + squash * 0.14);
  const bodyTop = -8 - bodyH;
  ctx.fillStyle = "#0b1026";
  roundRectPath(-bodyW / 2 - 2.5, bodyTop - 2.5, bodyW + 5, bodyH + 5, 14);
  ctx.fill();
  const bodyGrad = ctx.createLinearGradient(0, bodyTop, 0, -8);
  bodyGrad.addColorStop(0, "#fffaf0");
  bodyGrad.addColorStop(1, "#ddd5c2");
  ctx.fillStyle = bodyGrad;
  roundRectPath(-bodyW / 2, bodyTop, bodyW, bodyH, 12);
  ctx.fill();

  // 面罩与眼睛
  const vx = p.facing * 2;
  ctx.fillStyle = "#0e1633";
  roundRectPath(-10 + vx, bodyTop + 7, 20, 15, 7);
  ctx.fill();
  const blink = Math.sin(time * 1.3 + 0.4) > 0.97 ? 0.25 : 1;
  ctx.fillStyle = "#5ce1e6";
  ctx.shadowColor = "#5ce1e6";
  ctx.shadowBlur = 8;
  roundRectPath(-6 + vx, bodyTop + 11, 4.5, 7 * blink, 2.2);
  ctx.fill();
  roundRectPath(1.5 + vx, bodyTop + 11, 4.5, 7 * blink, 2.2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // 胸口 T 徽章
  ctx.fillStyle = "#ffd166";
  ctx.beginPath();
  ctx.arc(0, -17, 5.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1a1f38";
  ctx.font = font(8);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("T", 0, -16.4);

  // 天线
  ctx.strokeStyle = "#0b1026";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, bodyTop);
  ctx.lineTo(p.facing * 2, bodyTop - 9);
  ctx.stroke();
  ctx.strokeStyle = "#f4efe2";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, bodyTop);
  ctx.lineTo(p.facing * 2, bodyTop - 9);
  ctx.stroke();
  ctx.fillStyle = "#ffd166";
  ctx.beginPath();
  ctx.arc(p.facing * 2, bodyTop - 10, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 手套（最上层）
  ctx.save();
  if (sliding) ctx.globalAlpha = 0.75;
  ctx.fillStyle = "#0b1026";
  ctx.beginPath();
  ctx.arc(handX, handY, 11.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = handTaut ? "#ffb48f" : "#ffd166";
  ctx.beginPath();
  ctx.arc(handX, handY, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
  ctx.beginPath();
  ctx.arc(handX - 2.5, handY - 3, 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCursor() {
  if (game.state !== "playing") return;
  const aim = game.aim;
  const c = aim.cursor;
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
    ctx.moveTo(aim.hand.x, aim.hand.y);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(c.x, c.y);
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
  ctx.beginPath();
  ctx.arc(0, 0, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTrail() {
  for (const t of game.trail) {
    const k = clamp(t.life / t.maxLife, 0, 1);
    ctx.globalAlpha = k * 0.35;
    ctx.fillStyle = "#5ce1e6";
    ctx.beginPath();
    ctx.arc(t.x, t.y - 24, 16 * k + 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawParticles() {
  for (const pt of game.particles) {
    const k = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.globalAlpha = k;
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.size * (0.5 + k * 0.5), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawFloaters() {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = font(18);
  for (const f of game.floaters) {
    const k = clamp(f.life / f.maxLife, 0, 1);
    ctx.globalAlpha = Math.min(1, k * 1.6);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(8, 12, 28, 0.85)";
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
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

function render(time) {
  ctx.save();
  if (game.shake > 0) {
    const s = game.shake * 18;
    ctx.translate((game.rng() - 0.5) * s, (game.rng() - 0.5) * s);
  }
  drawBackground(time);

  ctx.save();
  ctx.translate(-cam.x, -cam.y);
  drawDecor();
  for (const plat of LEVEL.platforms) drawPlatform(plat);
  drawFlags(time);
  drawReach(time);
  drawHolds(time);
  drawTrail();
  drawPlayer(time);
  drawCursor();
  drawParticles();
  drawFloaters();
  ctx.restore();

  drawScreenFx();
  ctx.restore();
}

// --- 启动 ---
showOverlay("ready");
syncHud();
updateCamera(0, true);
updateAim();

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
  update(dt);
  render(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
