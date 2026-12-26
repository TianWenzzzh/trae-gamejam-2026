/**
 * main.js — 入口：主循环、状态机（ready / playing / over）与渲染
 *
 * 当前是占位玩法「星光收集」：30 秒内移动光点，收集尽可能多的星星。
 * 赛题公布后可以整体替换本文件，但请保持：main 永远可演示。
 */
import { clamp, lerp, circleHit, mulberry32, randomPoint, formatTime } from "./core.js";
import { createInput } from "./input.js";

const W = 960;
const H = 540;
const ROUND_SECONDS = 30;
const PLAYER_RADIUS = 15;
const PLAYER_SPEED = 430;
const STAR_RADIUS = 11;
const BEST_KEY = "trae-gamejam-2026:best";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const ui = {
  score: document.getElementById("hud-score"),
  timer: document.getElementById("hud-timer"),
  best: document.getElementById("hud-best"),
  overlay: document.getElementById("overlay"),
  title: document.getElementById("overlay-title"),
  desc: document.getElementById("overlay-desc"),
  hint: document.getElementById("overlay-hint"),
  button: document.getElementById("start-btn"),
};

const input = createInput(canvas, W, H);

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

const game = {
  state: "ready", // ready | playing | over
  time: ROUND_SECONDS,
  score: 0,
  best: loadBest(),
  rng: mulberry32((Date.now() ^ 0x9e3779b9) >>> 0),
  player: { x: W / 2, y: H / 2, vx: 0, vy: 0 },
  stars: [],
  particles: [],
  shake: 0,
};

// --- 像素完美适配：固定 960×540 backing store，CSS 整数倍放大 ---
canvas.width = W;
canvas.height = H;
ctx.imageSmoothingEnabled = false;

function resize() {
  const scale = Math.max(1, Math.floor(Math.min(window.innerWidth / W, window.innerHeight / H)));
  canvas.style.width = `${W * scale}px`;
  canvas.style.height = `${H * scale}px`;
}
resize();
window.addEventListener("resize", resize);

function syncHud() {
  ui.score.textContent = String(game.score);
  ui.timer.textContent = formatTime(game.time);
  ui.best.textContent = String(game.best);
}

function showOverlay(kind) {
  ui.overlay.hidden = false;
  if (kind === "over") {
    ui.title.textContent = "时间到";
    ui.desc.textContent = `本局得分 ${game.score} · 历史最佳 ${game.best}`;
    ui.hint.textContent = "空格 / 点击画面，再来一局";
    ui.button.textContent = "再来一局";
  } else {
    ui.title.textContent = "星光收集";
    ui.desc.textContent = "占位玩法 Starter：30 秒内移动光点，收集尽可能多的星星。";
    ui.hint.textContent = "WASD / 方向键移动 · 鼠标或手指拖动 · 空格 / 点击开始";
    ui.button.textContent = "开始游戏";
  }
}

function spawnStar() {
  const point = randomPoint(game.rng, W, H, 52);
  const angle = game.rng() * Math.PI * 2;
  const speed = 16 + game.rng() * 28;
  game.stars.push({
    x: point.x,
    y: point.y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    r: STAR_RADIUS * (0.8 + game.rng() * 0.5),
    phase: game.rng() * Math.PI * 2,
    hue: 42 + game.rng() * 20,
  });
}

function burst(x, y, hue, count = 14) {
  for (let i = 0; i < count; i += 1) {
    const angle = game.rng() * Math.PI * 2;
    const speed = 60 + game.rng() * 190;
    game.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.45 + game.rng() * 0.3,
      maxLife: 0.75,
      hue,
    });
  }
}

function startRound() {
  game.state = "playing";
  game.time = ROUND_SECONDS;
  game.score = 0;
  game.player = { x: W / 2, y: H / 2, vx: 0, vy: 0 };
  game.stars = [];
  game.particles = [];
  game.shake = 0;
  for (let i = 0; i < 4; i += 1) spawnStar();
  ui.overlay.hidden = true;
  syncHud();
}

function endRound() {
  game.state = "over";
  if (game.score > game.best) {
    game.best = game.score;
    saveBest(game.best);
  }
  showOverlay("over");
  syncHud();
}

function update(dt) {
  const action = input.consumeAction();
  if (action && game.state !== "playing") startRound();

  const playing = game.state === "playing";
  if (playing) {
    game.time = Math.max(0, game.time - dt);
    ui.timer.textContent = formatTime(game.time);
    if (game.time === 0) endRound();
  }

  // --- 玩家移动：键盘优先，其次指针跟随 ---
  const player = game.player;
  const axis = input.axis();
  let targetVx = axis.x * PLAYER_SPEED;
  let targetVy = axis.y * PLAYER_SPEED;
  if (axis.x === 0 && axis.y === 0 && input.pointer.active) {
    const dx = input.pointer.x - player.x;
    const dy = input.pointer.y - player.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 4) {
      targetVx = (dx / dist) * Math.min(PLAYER_SPEED, dist * 14);
      targetVy = (dy / dist) * Math.min(PLAYER_SPEED, dist * 14);
    }
  }
  const smooth = 1 - Math.pow(0.0008, dt);
  player.vx = lerp(player.vx, targetVx, smooth);
  player.vy = lerp(player.vy, targetVy, smooth);
  player.x = clamp(player.x + player.vx * dt, PLAYER_RADIUS, W - PLAYER_RADIUS);
  player.y = clamp(player.y + player.vy * dt, PLAYER_RADIUS, H - PLAYER_RADIUS);

  // --- 星星漂移（撞墙反弹）---
  for (const star of game.stars) {
    star.x += star.vx * dt;
    star.y += star.vy * dt;
    star.phase += dt * 3;
    if (star.x < star.r) {
      star.x = star.r;
      star.vx *= -1;
    }
    if (star.x > W - star.r) {
      star.x = W - star.r;
      star.vx *= -1;
    }
    if (star.y < star.r) {
      star.y = star.r;
      star.vy *= -1;
    }
    if (star.y > H - star.r) {
      star.y = H - star.r;
      star.vy *= -1;
    }
  }

  // --- 收集判定 ---
  if (playing) {
    for (let i = game.stars.length - 1; i >= 0; i -= 1) {
      const star = game.stars[i];
      if (circleHit(player.x, player.y, PLAYER_RADIUS, star.x, star.y, star.r)) {
        game.score += 1;
        burst(star.x, star.y, star.hue);
        game.shake = 0.12;
        game.stars.splice(i, 1);
        spawnStar();
        syncHud();
      }
    }
  }

  // --- 粒子与震屏 ---
  for (let i = game.particles.length - 1; i >= 0; i -= 1) {
    const p = game.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      game.particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 1 - 2.4 * dt;
    p.vy *= 1 - 2.4 * dt;
  }
  game.shake = Math.max(0, game.shake - dt);
}

function drawStar(star, time) {
  const pulse = 0.86 + 0.14 * Math.sin(time * 3 + star.phase);
  const r = Math.round(star.r * pulse);
  ctx.save();
  ctx.translate(Math.round(star.x), Math.round(star.y));
  ctx.shadowColor = `hsl(${star.hue} 100% 65%)`;
  ctx.shadowBlur = 22;
  ctx.fillStyle = `hsl(${star.hue} 100% 72%)`;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const radius = i % 2 === 0 ? r * 1.5 : r * 0.55;
    const angle = (Math.PI / 4) * i - Math.PI / 2;
    const px = Math.round(Math.cos(angle) * radius);
    const py = Math.round(Math.sin(angle) * radius);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1, Math.round(r * 0.32)), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPlayer(time) {
  const { x, y } = game.player;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));

  const glowRadius = Math.round(PLAYER_RADIUS * 2.6);
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, glowRadius);
  glow.addColorStop(0, "rgba(92, 225, 230, 0.85)");
  glow.addColorStop(0.45, "rgba(139, 123, 255, 0.35)");
  glow.addColorStop(1, "rgba(139, 123, 255, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, glowRadius, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowColor = "#5ce1e6";
  ctx.shadowBlur = 18;
  ctx.fillStyle = "#e8fdff";
  ctx.beginPath();
  ctx.arc(0, 0, PLAYER_RADIUS, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#5ce1e6";
  ctx.beginPath();
  ctx.arc(0, 0, Math.round(PLAYER_RADIUS * 0.55), 0, Math.PI * 2);
  ctx.fill();

  const ring = 1 + 0.12 * Math.sin(time * 5);
  ctx.strokeStyle = "rgba(92, 225, 230, 0.55)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, Math.round(PLAYER_RADIUS * 1.45 * ring), 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

function render(time) {
  ctx.save();
  if (game.shake > 0) {
    const s = game.shake * 40;
    ctx.translate(Math.round((game.rng() - 0.5) * s), Math.round((game.rng() - 0.5) * s));
  }

  const bg = ctx.createRadialGradient(
    Math.round(W * 0.5),
    Math.round(H * 0.42),
    40,
    Math.round(W * 0.5),
    Math.round(H * 0.5),
    Math.round(W * 0.72),
  );
  bg.addColorStop(0, "#1a2250");
  bg.addColorStop(0.55, "#0d1233");
  bg.addColorStop(1, "#070a1c");
  ctx.fillStyle = bg;
  ctx.fillRect(-20, -20, W + 40, H + 40);

  // 背景星尘（固定图案 + 轻微闪烁）
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  for (let i = 0; i < 70; i += 1) {
    const x = (i * 131 + 37) % W;
    const y = (i * 71 + 53) % H;
    const r = Math.max(1, Math.round(0.6 + ((i * 13) % 5) * 0.25));
    ctx.globalAlpha = 0.12 + 0.16 * (0.55 + 0.45 * Math.sin(time * 1.4 + i));
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (const star of game.stars) drawStar(star, time);

  for (const p of game.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = `hsl(${p.hue} 95% 70%)`;
    ctx.beginPath();
    ctx.arc(Math.round(p.x), Math.round(p.y), Math.max(1, Math.round(2.6 * alpha + 0.8)), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  drawPlayer(time);
  ctx.restore();
}

// --- 启动 ---
for (let i = 0; i < 4; i += 1) spawnStar();
showOverlay("ready");
syncHud();

ui.button.addEventListener("click", () => {
  if (game.state !== "playing") startRound();
});

ui.overlay.addEventListener("pointerdown", (event) => {
  if (event.target === ui.button) return;
  if (game.state !== "playing") startRound();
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
