/**
 * climb.js — 「搭把手 · 一起上山」双人合作攀岩（P1 键盘控腿 · P2 鼠标控手）
 *
 * P1 键盘控腿：←/→ 移动，空格跳跃（跳得矮，够不到高台）
 * P2 鼠标控手：瞄准岩点，进范围亮圈，点击抓住并把身体拉上去（臂长有限）
 * 核心节奏：跳起 → 抓握窗口 → 拉上去；抓空只计失误，掉出平台才滑回检查点（扣 3 秒）
 */
import { clamp, lerp, mulberry32 } from "./src/core.js";
import {
  ARM_LENGTH,
  GRAB_RADIUS,
  SPEED_TARGET,
  RESPAWN_INVULN,
  mergeFailureCallout,
  tickInvulnerability,
  easeOutCubic,
  easeInOutCubic,
  formatElapsed,
  computeHand,
  holdInReach,
  nearestHold,
  pickTargetHold,
  aabbOverlap,
  computeMedals,
  PACK_RADIUS,
  effectiveArmLength,
  pickTargetPack,
} from "./climb-core.js";
import { createClimbInput } from "./climb-input.js";
import { createBackground, BG_PALETTE, BG_HEIGHT, bayer } from "./src/background.js";
import { TraeCharacter } from "./src/trae-character.js";

// --- 画布与物理常量 ---
const W = 960;
const H = 600;
const WORLD_W = 3100;
const WORLD_H = 1400;
const HERO_SCALE = 2; // TraeCharacter 40×40 逻辑网格 → 80×80 最近邻放大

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
const CALLOUT_LIFE = 1.45; // 失败提示停留时长（秒）
const BEST_KEY = "trae-climb-best-v1"; // 本地最佳登顶记录
const PHOTO_CAPTION = "TRAE Friends @太原 · 在一起又一年";
const PHOTO_FRIENDS = [
  { skin: "hero", x: 2735 },
  { skin: "barista", x: 2801 },
  { skin: "scout", x: 2867 },
];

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

// --- 可拾取技能包：P2 准星点中即拾取，不拉拽、不占抓握次数 ---
const SKILL_PACKS = [
  { id: "long-arm", name: "长臂", x: 1350, y: 1195, hue: 188 },
  { id: "double-jump", name: "二段跳", x: 2200, y: 545, hue: 44 },
];
const PACK_FRAME = [
  "...ooooo...",
  "..occccco..",
  ".occhhccco.",
  "ochccccccco",
  "ochccccccco",
  "ochccccccco",
  "ochccccccco",
  "occccccccco",
  ".occccccco.",
  "..occccco..",
  "...ooooo...",
];
const PACK_GLYPHS = {
  // 长臂：向右伸长的箭头
  "long-arm": [
    ".......",
    ".ww....",
    "..ww...",
    "wwwwwww",
    "..ww...",
    ".ww....",
    ".......",
  ],
  // 二段跳：两层向上的箭头
  "double-jump": [
    "...w...",
    "..www..",
    ".ww.ww.",
    "...w...",
    "..www..",
    ".ww.ww.",
    ".......",
  ],
};

// --- DOM ---
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
// 背景模块（静态图层只在启动时烘焙一次，每帧只做整数坐标 drawImage）
const bg = createBackground({ seed: 20261226 });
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
  best: document.getElementById("overlay-best"),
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
  shield: () => tone({ freq: 880, endFreq: 1180, dur: 0.07, type: "sine", vol: 0.025 }),
  fail: () => {
    tone({ freq: 260, endFreq: 70, dur: 0.3, type: "square", vol: 0.055 });
    tone({ freq: 130, endFreq: 55, dur: 0.34, type: "triangle", vol: 0.06, delay: 0.04 });
  },
  checkpoint: () => {
    tone({ freq: 660, dur: 0.09, type: "triangle", vol: 0.055 });
    tone({ freq: 880, dur: 0.1, type: "triangle", vol: 0.055, delay: 0.09 });
    tone({ freq: 1100, dur: 0.18, type: "triangle", vol: 0.055, delay: 0.18 });
  },
  skill: () => {
    tone({ freq: 620, endFreq: 930, dur: 0.1, type: "triangle", vol: 0.06 });
    tone({ freq: 930, endFreq: 1240, dur: 0.14, type: "triangle", vol: 0.055, delay: 0.08 });
    tone({ freq: 1240, endFreq: 1560, dur: 0.16, type: "sine", vol: 0.04, delay: 0.17 });
  },
  doubleJump: () => {
    tone({ freq: 520, endFreq: 820, dur: 0.09, type: "square", vol: 0.035 });
    tone({ freq: 780, endFreq: 1180, dur: 0.1, type: "triangle", vol: 0.04, delay: 0.04 });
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
    airJumpUsed: false, // 二段跳是否已用（落地重置）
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
  packs: SKILL_PACKS.map((pack, index) => ({ ...pack, picked: false, phase: index * 1.7 })),
  skills: { longArm: false, doubleJump: false },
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
  invuln: 0, // 重生保护剩余秒数（>0 时免疫滑落/抓空）
  failureCallout: null, // 失败归因大提示（同类连续失败合并计数）
  calloutPop: 0,
  whiffFlash: 0,
  shieldPing: 0,
  camAnchorY: LEVEL.start.y,
  medalResults: computeMedals({}),
  best: null, // 最佳登顶记录 { time, medals }
  rng: mulberry32(0xc11b5),
  aim: {
    shoulder: { x: 0, y: 0 },
    cursor: { x: 0, y: 0 },
    hand: { x: 0, y: 0, taut: false },
    targetHold: null,
    hoverHold: null,
    packTarget: null,
    pullHold: null,
  },
};

// 像素主角（仅表现层：皮肤 / 动作 / 朝向，不参与物理与判定）
const hero = new TraeCharacter({ skin: "hero", scale: HERO_SCALE });

// 登顶合影：三位 Trae Friends 并肩站在山顶（仅表现层）
const photoFriends = PHOTO_FRIENDS.map(({ skin, x }, index) => ({
  x,
  character: new TraeCharacter({ skin, scale: HERO_SCALE, action: "idle" }),
  phase: index * 0.22,
}));

// --- 最佳成绩：localStorage 读写（不可用时静默降级为无记录） ---
function readBestRecord() {
  try {
    const raw = window.localStorage.getItem(BEST_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    const time = Number(data?.time);
    const medals = Number(data?.medals);
    if (!Number.isFinite(time) || time < 0) return null;
    return {
      time,
      medals: Number.isFinite(medals) ? Math.max(0, Math.min(4, Math.round(medals))) : 0,
    };
  } catch {
    return null;
  }
}

function writeBestRecord(record) {
  try {
    window.localStorage.setItem(BEST_KEY, JSON.stringify(record));
  } catch {
    // 隐私模式 / 禁用存储时不影响游玩
  }
}

function updateBestRecord(elapsed, medals) {
  const prev = game.best;
  if (!prev || elapsed < prev.time || (elapsed === prev.time && medals > prev.medals)) {
    game.best = { time: elapsed, medals };
    writeBestRecord(game.best);
  }
  return game.best;
}

/** 最佳用时格式：mm:ss.d（分钟固定两位） */
function formatBestTime(seconds) {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  const whole = Math.floor(rest);
  const tenth = Math.floor((rest - whole) * 10);
  return `${String(m).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${tenth}`;
}

function bestRecordText(record) {
  if (!record) return "暂无记录";
  return `最佳 ${formatBestTime(record.time)} · ${record.medals} 勋章`;
}

game.best = readBestRecord();

// 调试 / 自动化验证用的只读句柄（不影响玩法）
window.__traeClimb = { game, cam, LEVEL, W, H, ARM_LENGTH, effectiveArmLength, hero, bg, photoFriends, BEST_KEY };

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
      color: "rgba(241, 234, 219, 0.85)",
      gravity: -10,
    });
  }
}

function addFloater(text, x, y, color) {
  // 同一位置的旧飘字让位，避免「抓住 / 上来了 / 检查点」叠在一起
  game.floaters = game.floaters.filter((f) => Math.hypot(f.x - x, f.y - y) > 70);
  game.floaters.push({ text, x, y, life: 0.95, maxLife: 0.95, color });
}

function triggerFailureCallout(kind, hint = "") {
  const next = mergeFailureCallout(game.failureCallout, kind, game.time, { hint });
  game.failureCallout = { ...next, life: CALLOUT_LIFE, maxLife: CALLOUT_LIFE };
  game.calloutPop = 1;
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
  hero.setAction("idle");
  hero.facing = 1;
  hero.time = 0;
  for (const hold of game.holds) hold.used = false;
  for (const pack of game.packs) pack.picked = false;
  game.skills.longArm = false;
  game.skills.doubleJump = false;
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
  game.invuln = 0;
  game.failureCallout = null;
  game.calloutPop = 0;
  game.whiffFlash = 0;
  game.shieldPing = 0;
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
  game.failureCallout = null;
  game.invuln = 0;
  const p = game.player;
  p.vx = 0;
  p.vy = 0;
  hero.play("cheer", 30);
  game.medalResults = computeMedals({
    finished: true,
    falls: game.falls,
    whiffs: game.whiffs,
    elapsed: game.elapsed,
  });
  updateBestRecord(game.elapsed, game.medalResults.filter((medal) => medal.earned).length);
  for (const friend of photoFriends) {
    friend.character.time = friend.phase;
    friend.character.actionTime = 0;
    friend.character.setAction("cheer");
  }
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
  if (p.mode === "sliding" || game.invuln > 0) return;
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
  hero.play("hit", 0.7);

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
  triggerFailureCallout("fall");
  sfx.fail();
  ui.falls.textContent = String(game.falls);
}

/** 重生保护期间的等效保护：掉出界也直接送回检查点，不计数、不罚时 */
function rescueToCheckpoint() {
  const p = game.player;
  p.x = game.checkpoint.x;
  p.y = game.checkpoint.y;
  p.vx = 0;
  p.vy = 0;
  p.mode = "normal";
  p.grounded = true;
  p.jumpBuffer = 0;
  p.coyote = COYOTE_TIME;
  game.pull = null;
  input.flushJump();
  updateCamera(0, true);
  burst(p.x, p.y - 20, 190, 8, 110);
  addFloater("保护中 · 回到检查点", p.x, p.y - 128, "#b9d7ff");
}

function showOverlay(kind) {
  ui.overlay.hidden = false;
  ui.overlay.scrollTop = 0;
  ui.overlay.classList.toggle("is-over", kind === "over");
  canvas.style.cursor = "default";
  if (kind === "over") {
    ui.eyebrow.textContent = "登顶成功 · 搭把手 · 一起上山";
    ui.title.textContent = "登顶成功!";
    ui.desc.textContent = `用时 ${formatElapsed(game.elapsed)}（已含滑落罚时 +${PENALTY_SECONDS} 秒 × ${game.falls}）· 抓握 ${game.grabs} 次`;
    ui.controls.hidden = true;
    ui.medals.hidden = false;
    ui.stats.hidden = false;
    ui.stats.textContent = `滑落 ${game.falls} 次 · 抓空/够不到 ${game.whiffs} 次 · 抓握 ${game.grabs} 次 · 极速门槛 ${SPEED_TARGET} 秒`;
    ui.hint.textContent = "空格 / 回车 / 点击按钮 再来一次 · R 重开 · M 静音";
    ui.button.textContent = "再爬一次";
  } else {
    ui.eyebrow.textContent = "TRAE x GameJam 2026 · trae线下创作";
    ui.title.textContent = "搭把手 · 一起上山";
    ui.desc.textContent =
      "P1 用键盘控腿跑跳，P2 用鼠标控手抓握：跳起 → 岩点亮圈 → 点击抓住 → 把身体拉上去。抓空只计失误，掉出平台才滑回最近检查点并 +3 秒。";
    ui.controls.hidden = false;
    ui.medals.hidden = true;
    ui.stats.hidden = true;
    ui.hint.textContent = "空格 / 回车 / 点击按钮开始 · R 重开 · M 静音";
    ui.button.textContent = "开始攀登";
  }
  syncBest();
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
  const grabRadius = input.pointer.touch ? GRAB_RADIUS * 2.2 : GRAB_RADIUS;
  const armLen = effectiveArmLength(game.skills.longArm);
  const packRadius = input.pointer.touch ? PACK_RADIUS * 2.2 : PACK_RADIUS;
  const aim = game.aim;
  aim.shoulder = shoulder;
  aim.cursor = cursor;
  aim.packTarget = normal ? pickTargetPack(game.packs, cursor, packRadius) : null;
  aim.targetHold = normal ? pickTargetHold(game.holds, shoulder, cursor, armLen, grabRadius) : null;
  aim.hoverHold = normal ? nearestHold(game.holds, cursor, grabRadius) : null;
  aim.hand = computeHand(shoulder, cursor, armLen);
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
  if (p.grounded) p.airJumpUsed = false;

  if (p.jumpBuffer > 0 && p.coyote > 0) {
    p.vy = -JUMP_V;
    p.grounded = false;
    p.coyote = 0;
    p.jumpBuffer = 0;
    p.squash = -0.35;
    dust(p.x, p.y, 4);
    sfx.jump();
  } else if (p.jumpBuffer > 0 && game.skills.doubleJump && !p.airJumpUsed && !p.grounded) {
    // 二段跳：仅拾取技能后生效，落地重置；起跳速度与一段跳相同，不改变一段跳高度
    p.vy = -JUMP_V;
    p.airJumpUsed = true;
    p.jumpBuffer = 0;
    p.squash = -0.35;
    dust(p.x, p.y, 4);
    burst(p.x, p.y - 18, 44, 8, 120);
    sfx.doubleJump();
  }

  // 松开空格提前收力：点按小跳，按住满跳
  if (!input.jumpHeld() && p.vy < -JUMP_CUT) p.vy = -JUMP_CUT;

  p.vy = Math.min(p.vy + GRAVITY * dt, MAX_FALL_SPEED);

  const wasGrounded = p.grounded;
  const impact = p.vy;
  moveAndCollide(dt);
  if (p.grounded) p.airJumpUsed = false; // 落地即重置二段跳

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

  if (p.y > KILL_Y) {
    if (game.invuln > 0) rescueToCheckpoint();
    else fail();
  }
}

function startGrab(hold) {
  const p = game.player;
  p.mode = "pulling";
  p.grounded = false;
  p.vx = 0;
  p.vy = 0;
  p.squash = -0.2;
  p.facing = 1;
  hero.facing = 1;
  hero.play("cheer", 0.42);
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
    game.invuln = RESPAWN_INVULN; // 回到检查点后 1 秒保护
    input.flushJump();
    updateCamera(0, true);
    burst(p.x, p.y - 20, 195, 12, 120);
    addFloater("回到检查点 · 保护 1 秒", p.x, p.y - 128, "#b9d7ff");
  }
}

function collectPack(pack) {
  if (pack.picked) return;
  pack.picked = true;
  if (pack.id === "long-arm") game.skills.longArm = true;
  else if (pack.id === "double-jump") game.skills.doubleJump = true;
  burst(pack.x, pack.y, pack.hue, 22, 190);
  addFloater(`获得技能 · ${pack.name}`, pack.x, pack.y - 48, `hsl(${pack.hue} 95% 74%)`);
  game.shake = Math.max(game.shake, 0.18);
  sfx.skill();
}

function handleClick() {
  const aim = game.aim;
  // 触屏：落指先当移动准星，空点不记抓空；点到技能包 / 岩点附近才结算
  if (input.pointer.touch && !aim.packTarget && !aim.targetHold && !aim.hoverHold) return;
  // 技能包：点中即拾取，不拉拽、不占抓握次数
  if (aim.packTarget) {
    collectPack(aim.packTarget);
    return;
  }
  if (aim.targetHold) {
    startGrab(aim.targetHold);
    return;
  }
  // 重生保护期间：抓空不计数、不产生新提示，只给护盾反馈
  if (game.invuln > 0) {
    game.armSnap = 0.1;
    game.shieldPing = 0.25;
    sfx.shield();
    return;
  }
  game.whiffs += 1;
  game.armSnap = 0.18;
  game.whiffFlash = 0.55;
  const hover = aim.hoverHold;
  if (hover) {
    addFloater("够不到 · 臂长有限", hover.x, hover.y - 42, "#ff9c9c");
    burst(hover.x, hover.y, 0, 4, 70);
    triggerFailureCallout("whiff", "P2 · 够不到 · 臂长有限");
  } else {
    burst(aim.cursor.x, aim.cursor.y, 46, 5, 60);
    triggerFailureCallout("whiff");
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
  game.whiffFlash = Math.max(0, game.whiffFlash - dt * 2.4);
  game.calloutPop = Math.max(0, game.calloutPop - dt * 5);
  game.shieldPing = Math.max(0, game.shieldPing - dt * 4);
  if (game.failureCallout) {
    game.failureCallout.life -= dt;
    if (game.failureCallout.life <= 0) game.failureCallout = null;
  }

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
  hero.update(dt);
  for (const friend of photoFriends) friend.character.update(dt);
  if (input.consumeMute()) toggleMute();
  if (input.consumeRestart()) {
    startRun();
    return;
  }

  if (game.state === "ready") {
    hero.setMotion({ vx: 0, vy: 0, grounded: true });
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
  game.invuln = tickInvulnerability(game.invuln, dt);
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
  // 表现层只读运动状态：vx / vy / grounded → idle / run / jump / fall（抓握 / 滑落的锁定动作不被打断）
  hero.setMotion({ vx: p.vx, vy: p.vy, grounded: p.grounded });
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

function syncBest() {
  if (!ui.best) return;
  ui.best.textContent = bestRecordText(game.best);
  ui.best.classList.toggle("is-empty", !game.best);
}

function syncHud() {
  ui.falls.textContent = String(game.falls);
  lastTimerText = "";
  syncTimer();
  syncStage();
  syncMedals();
}

// --- 渲染：背景（三层视差：远山 / 云海 / 奶白岩石，按相机位置滚动） ---
const BG_BASE_CAM_Y = WORLD_H - H; // 山脚：相机最低点
const BG_TOP_CAM_Y = 114; // 山顶：相机最高点附近
const BG_VERTICAL_SHIFT = 96; // 登高时背景整体下移（8 的倍数，与天空半调点阵对齐），露出更多天空
const BG_EXTRA_H = H - BG_HEIGHT; // 画布 600 比背景模块 540 高 60px
// 相机横向行程 2140px，给背景一个统一的滚动缩放，让岩石视差余量正好铺满整段关卡
const BG_SCROLL_SCALE =
  (bg.layout.rockWidth - bg.width) / (bg.parallax.rock * (WORLD_W - W));

function hexRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function makePixelStrip(w, h, paint) {
  const strip = document.createElement("canvas");
  strip.width = w;
  strip.height = h;
  const sctx = strip.getContext("2d");
  const img = sctx.createImageData(w, h);
  paint(img.data);
  sctx.putImageData(img, 0, 0);
  return strip;
}

// 顶部天空续接条：同色板 + 同相位半调圆点，背景下移时无缝盖住上方空隙
const skyTopStrip = makePixelStrip(W, 120, (data) => {
  const deep = hexRgb(BG_PALETTE.skyDeep);
  for (let y = 0; y < 120; y += 1) {
    const rowOffset = ((y >> 3) & 1) << 2;
    for (let x = 0; x < W; x += 1) {
      let [r, g, b] = deep;
      if (((x + rowOffset) & 7) < 2 && (y & 7) < 2) {
        const a = 0.24 * (0.82 + 0.18 * (1 - x / W));
        r = Math.round(r + (255 - r) * a);
        g = Math.round(g + (255 - g) * a);
        b = Math.round(b + (255 - b) * a);
      }
      const o = (y * W + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
});

// 底部续接条：背景模块最底行是前景云海的纯白，向下 60px 用同色系白→蓝灰抖动续接
const cloudStrip = makePixelStrip(W, BG_EXTRA_H, (data) => {
  const white = hexRgb(BG_PALETTE.cloud);
  const haze = hexRgb(BG_PALETTE.haze);
  for (let y = 0; y < BG_EXTRA_H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const c = 1 - y * 0.0095 > bayer(x, y) ? white : haze;
      const o = (y * W + x) * 4;
      data[o] = c[0];
      data[o + 1] = c[1];
      data[o + 2] = c[2];
      data[o + 3] = 255;
    }
  }
});

function drawBackground(time) {
  const scrollX = cam.x * BG_SCROLL_SCALE;
  // 相机越低（cam.y 越大）越靠山脚；登高时背景下移、露出更多天空
  const k = clamp((BG_BASE_CAM_Y - cam.y) / (BG_BASE_CAM_Y - BG_TOP_CAM_Y), 0, 1);
  const offsetY = Math.round(k * BG_VERTICAL_SHIFT);

  ctx.fillStyle = BG_PALETTE.skyDeep;
  ctx.fillRect(0, 0, W, H);
  if (offsetY > 0) ctx.drawImage(skyTopStrip, 0, 120 - offsetY, W, offsetY, 0, 0, W, offsetY);

  ctx.save();
  ctx.translate(0, offsetY);
  bg.draw(ctx, time, { scrollX });
  ctx.restore();

  const gapTop = BG_HEIGHT + offsetY;
  if (gapTop < H) {
    const gap = H - gapTop;
    ctx.drawImage(cloudStrip, 0, 0, W, gap, 0, gapTop, W, gap);
  }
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
  // 木桩（蓝灰）
  ctx.fillStyle = "#6d90be";
  roundRectPath(boardX + boardW / 2 - 3, boardY + boardH - 2, 6, 64, 3);
  ctx.fill();
  // 木牌：奶白底 + 蓝灰描边 + 深色字，日间背景下可读
  ctx.fillStyle = "rgba(241, 234, 219, 0.96)";
  roundRectPath(boardX, boardY, boardW, boardH, 8);
  ctx.fill();
  ctx.strokeStyle = "#6d90be";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#29231f";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, boardX + boardW / 2, boardY + boardH / 2 + 1);
  ctx.restore();
}

function drawDecor() {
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

  const topColor = plat.tone === "summit" ? "#ffd166" : plat.tone === "ledge" ? "#e6dfcf" : "#4a9b74";
  const topLight = plat.tone === "summit" ? "#fff3c4" : plat.tone === "ledge" ? "#fffaf0" : "#8fe0b0";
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
  ctx.strokeStyle = "#33406b";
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
  ctx.arc(0, 0, effectiveArmLength(game.skills.longArm), 0, Math.PI * 2);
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
  const armLen = effectiveArmLength(game.skills.longArm);
  for (const hold of game.holds) {
    const { x, y } = hold;
    const inReach = !hold.used && holdInReach(shoulder, hold, armLen);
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

/** 技能包：像素徽章 + 微光，未拾取时上下浮动；准星点中时亮圈提示 */
function drawPacks(time) {
  const aim = game.aim;
  for (const pack of game.packs) {
    if (pack.picked) continue;
    const bob = Math.sin(time * 2.2 + pack.phase) * 5;
    const x = pack.x;
    const y = pack.y + bob;
    const isTarget = aim.packTarget === pack;
    const pulse = 0.5 + 0.5 * Math.sin(time * 3.4 + pack.phase);
    const mainColor = `hsl(${pack.hue} 85% 52%)`;
    const lightColor = `hsl(${pack.hue} 95% 74%)`;

    ctx.save();
    // 微光
    const glowR = 46 + pulse * 10;
    const glow = ctx.createRadialGradient(x, y, 6, x, y, glowR);
    glow.addColorStop(0, `hsla(${pack.hue}, 95%, 72%, ${0.34 + pulse * 0.16})`);
    glow.addColorStop(1, `hsla(${pack.hue}, 95%, 72%, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, glowR, 0, Math.PI * 2);
    ctx.fill();

    // 像素徽章（11×11 网格，每格 4px）
    const cell = 4;
    const ox = Math.round(x - (11 * cell) / 2);
    const oy = Math.round(y - (11 * cell) / 2);
    const palette = { o: "#0b1026", c: mainColor, h: lightColor, w: "#fff8e0" };
    for (let row = 0; row < 11; row += 1) {
      for (let col = 0; col < 11; col += 1) {
        const ch = PACK_FRAME[row][col];
        if (ch === ".") continue;
        ctx.fillStyle = palette[ch];
        ctx.fillRect(ox + col * cell, oy + row * cell, cell, cell);
      }
    }
    const glyph = PACK_GLYPHS[pack.id];
    if (glyph) {
      for (let row = 0; row < 7; row += 1) {
        for (let col = 0; col < 7; col += 1) {
          if (glyph[row][col] !== "w") continue;
          ctx.fillStyle = palette.w;
          ctx.fillRect(ox + (col + 2) * cell, oy + (row + 2) * cell, cell, cell);
        }
      }
    }

    if (isTarget) {
      const ring = 1 + 0.08 * Math.sin(time * 12);
      ctx.strokeStyle = lightColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 31 * ring, 0, Math.PI * 2);
      ctx.stroke();
      drawHoldLabel(x, y - 42, `点击拾取 · ${pack.name}`, lightColor);
    } else {
      drawHoldLabel(x, y + 38, pack.name, lightColor);
    }
    ctx.restore();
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

function drawPlayer(time) {
  if (game.state === "over") return; // 登顶后由山顶三人合影接管画面
  const p = game.player;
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
  const invuln = game.invuln > 0;
  // 重生保护：角色快速闪烁提示无敌
  const blink = invuln ? (Math.sin(game.time * 28) > 0 ? 1 : 0.32) : 1;
  ctx.save();
  if (sliding) ctx.globalAlpha = 0.55 + 0.35 * Math.sin(time * 40);
  else if (invuln) ctx.globalAlpha = blink;

  // P2 抓握手臂（画在角色后面）
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const elbow = armElbow(shoulder.x, shoulder.y, handX, handY);
  ctx.strokeStyle = "#29231f";
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(shoulder.x, shoulder.y);
  ctx.quadraticCurveTo(elbow.x, elbow.y, handX, handY);
  ctx.stroke();
  ctx.strokeStyle = handTaut ? "#ffb48f" : "#f4f1ea";
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(shoulder.x, shoulder.y);
  ctx.quadraticCurveTo(elbow.x, elbow.y, handX, handY);
  ctx.stroke();

  // 像素主角：TraeCharacter（40×40 最近邻放大），落位取屏幕整数像素保持锐利
  const sx = Math.round(p.x - cam.x);
  const sy = Math.round(p.y - cam.y);
  ctx.save();
  ctx.translate(cam.x + sx, cam.y + sy);
  hero.draw(ctx, 0, 0, {
    shadow: p.grounded && !sliding,
    shadowScale: 0.85,
  });
  ctx.restore();
  ctx.restore();

  // 手套（最上层）
  ctx.save();
  if (sliding) ctx.globalAlpha = 0.75;
  else if (invuln) ctx.globalAlpha = Math.max(0.4, blink);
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

/** 重生保护：像素四角护盾 + 剩余时间收束，抓空被挡下时外扩一圈 */
function drawInvulnShield(time) {
  if (game.state !== "playing" || game.invuln <= 0) return;
  const p = game.player;
  const k = clamp(game.invuln / RESPAWN_INVULN, 0, 1);
  const cx = Math.round(p.x);
  const cy = Math.round(p.y - 24);
  const r = 34 + Math.round(Math.sin(time * 10) * 2);
  const len = 9;
  const thick = 3;
  ctx.save();
  ctx.globalAlpha = 0.45 + 0.45 * k;
  ctx.fillStyle = "#8ef3f6";
  const corners = [
    [-r, -r, 1, 1],
    [r, -r, -1, 1],
    [-r, r, 1, -1],
    [r, r, -1, -1],
  ];
  for (const [x, y, sx, sy] of corners) {
    ctx.fillRect(cx + x - (sx < 0 ? len : 0), cy + y - (sy < 0 ? thick : 0), len, thick);
    ctx.fillRect(cx + x - (sx < 0 ? thick : 0), cy + y - (sy < 0 ? len : 0), thick, len);
  }
  if (game.shieldPing > 0) {
    const pr = r + Math.round((1 - game.shieldPing / 0.25) * 16);
    ctx.globalAlpha = clamp(game.shieldPing / 0.25, 0, 1);
    ctx.strokeStyle = "#8ef3f6";
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - pr, cy - pr, pr * 2, pr * 2);
  }
  ctx.restore();
}

function drawCursor() {
  if (game.state !== "playing") return;
  const aim = game.aim;
  const c = aim.cursor;
  const isPack = Boolean(aim.packTarget);
  const isTarget = Boolean(aim.targetHold) || isPack;
  const isOut = Boolean(aim.hoverHold) && !aim.targetHold && !isPack;
  const color = isPack ? "#8ef3f6" : isTarget ? "#ffd166" : isOut ? "#ff8a8a" : "rgba(232, 240, 255, 0.85)";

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
    const s = Math.round(16 * k + 4);
    ctx.globalAlpha = k * 0.35;
    ctx.fillStyle = "#5ce1e6";
    ctx.fillRect(Math.round(t.x - s / 2), Math.round(t.y - 24 - s / 2), s, s);
  }
  ctx.globalAlpha = 1;
}

function drawParticles() {
  for (const pt of game.particles) {
    const k = clamp(pt.life / pt.maxLife, 0, 1);
    const s = Math.max(2, Math.round(pt.size * (0.5 + k * 0.5)));
    ctx.globalAlpha = k;
    ctx.fillStyle = pt.color;
    ctx.fillRect(Math.round(pt.x - s / 2), Math.round(pt.y - s / 2), s, s);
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
  if (game.whiffFlash > 0) {
    const a = game.whiffFlash * 0.3;
    const grad = ctx.createRadialGradient(W / 2, H * 0.45, H * 0.3, W / 2, H * 0.45, W * 0.6);
    grad.addColorStop(0, "rgba(255, 209, 102, 0)");
    grad.addColorStop(1, `rgba(255, 209, 102, ${a})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }
  if (game.finishFlash > 0) {
    ctx.fillStyle = `rgba(255, 244, 214, ${game.finishFlash * 0.45})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/** 失败归因屏幕大提示：抓空=金黄「手没接住！」，滑落=珊瑚红「腿没蹬上！」；位于 HUD 之间不挡信息 */
function drawFailureCallout() {
  const c = game.failureCallout;
  if (!c || game.state !== "playing") return;
  const k = clamp(c.life / c.maxLife, 0, 1);
  const fade = Math.min(1, k / 0.28);
  const pop = 1 + 0.14 * easeOutCubic(clamp(game.calloutPop, 0, 1));
  const color = c.kind === "whiff" ? "#ffd166" : "#ff8b8b";
  const border = c.kind === "whiff" ? "rgba(255, 209, 102, 0.6)" : "rgba(255, 139, 139, 0.65)";
  const title = c.count > 1 ? `${c.title} ×${c.count}` : c.title;

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.translate(W / 2, 168);
  ctx.scale(pop, pop);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";

  // 大号飘字：深色粗描边 + 硬阴影，像素风且压在亮背景上也清晰
  ctx.font = font(40, "900");
  ctx.lineWidth = 10;
  ctx.strokeStyle = "rgba(8, 12, 28, 0.92)";
  ctx.strokeText(title, 0, 0);
  ctx.fillStyle = "rgba(8, 12, 28, 0.6)";
  ctx.fillText(title, 3, 4);
  ctx.fillStyle = color;
  ctx.fillText(title, 0, 0);

  // 副提示胶囊：说明是谁的锅 / 罚时
  ctx.font = font(14);
  const hintW = ctx.measureText(c.hint).width + 28;
  ctx.fillStyle = "rgba(8, 12, 28, 0.84)";
  roundRectPath(-hintW / 2, 34, hintW, 27, 13);
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#eef2ff";
  ctx.fillText(c.hint, 0, 48);
  ctx.restore();
}

/** 登顶合影：三位 Trae Friends（hero / barista / scout）并肩站在山顶欢呼，scout 举 TRAE 绿旗 */
function drawSummitPhoto(time) {
  if (game.state !== "over") return;
  const feetY = LEVEL.finish.y;
  for (const friend of photoFriends) {
    const sx = Math.round(friend.x - cam.x);
    const sy = Math.round(feetY - cam.y);
    friend.character.draw(ctx, sx, sy, { shadow: true, shadowScale: 0.85 });
  }
}

/** 合影文案：像素牌 + TRAE 绿描边，叠在山顶合影上方，不进入左侧结算面板 */
function drawSummitCaption() {
  if (game.state !== "over") return;
  ctx.save();
  ctx.font = font(19, "900");
  const textW = ctx.measureText(PHOTO_CAPTION).width;
  const boxW = Math.ceil(textW) + 34;
  const boxH = 36;
  const cx = 756;
  const cy = 258;
  const x0 = cx - boxW / 2;
  const y0 = cy - boxH / 2;

  ctx.fillStyle = "rgba(8, 12, 28, 0.86)";
  roundRectPath(x0, y0, boxW, boxH, 6);
  ctx.fill();
  ctx.strokeStyle = "#8CDB3E";
  ctx.lineWidth = 2;
  ctx.stroke();

  // 四角像素钉
  ctx.fillStyle = "#ffd166";
  for (const [px, py] of [
    [x0 + 4, y0 + 4],
    [x0 + boxW - 8, y0 + 4],
    [x0 + 4, y0 + boxH - 8],
    [x0 + boxW - 8, y0 + boxH - 8],
  ]) {
    ctx.fillRect(px, py, 4, 4);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(4, 8, 20, 0.7)";
  ctx.fillText(PHOTO_CAPTION, cx + 1, cy + 2);
  ctx.fillStyle = "#fff7e0";
  ctx.fillText(PHOTO_CAPTION, cx, cy + 1);
  ctx.restore();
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
  drawPacks(time);
  drawTrail();
  drawPlayer(time);
  drawInvulnShield(time);
  drawCursor();
  drawParticles();
  drawFloaters();
  ctx.restore();

  drawScreenFx();
  ctx.restore();
  drawSummitPhoto(time);
  drawSummitCaption();
  drawFailureCallout();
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
