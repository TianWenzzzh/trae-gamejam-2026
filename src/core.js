/**
 * core.js — 纯函数工具（无 DOM、无全局状态，可被 node --test 直接测试）
 * 抓握 / 手臂 / 碰撞等手感核心来自已验证的原型（prototype/climb-core.js），保持行为不变。
 */

/** 臂长：肩部到岩点的最大抓握距离（px） */
export const ARM_LENGTH = 180;
/** 长臂技能解锁后的臂长（px） */
export const LONG_ARM_LENGTH = 252;
/** 抓握半径：光标离岩点中心多近算瞄准 */
export const GRAB_RADIUS = 42;

/** 把数值限制在 [min, max] 区间内 */
export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** 线性插值 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** 圆与圆是否相交（碰撞检测） */
export function circleHit(ax, ay, ar, bx, by, br) {
  const dx = ax - bx;
  const dy = ay - by;
  const r = ar + br;
  return dx * dx + dy * dy <= r * r;
}

/** 可复现的伪随机数生成器（mulberry32），返回 [0, 1) */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 在矩形内随机取一点（四边留出 margin 安全边距） */
export function randomPoint(rng, width, height, margin = 0) {
  const m = clamp(margin, 0, Math.min(width, height) / 2);
  return {
    x: m + rng() * (width - m * 2),
    y: m + rng() * (height - m * 2),
  };
}

/** 把秒数格式化为 m:ss（向上取整，负数按 0 处理） */
export function formatTime(totalSeconds) {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

/** 由跳跃高度与重力反推起跳速度：v = sqrt(2 g h) */
export function jumpVelocity(height, gravity) {
  return Math.sqrt(2 * height * gravity);
}

/** 三次缓出：用于「拉上去」与抓握反馈 */
export function easeOutCubic(t) {
  const k = clamp(t, 0, 1);
  return 1 - Math.pow(1 - k, 3);
}

/** 三次缓入缓出：用于滑回检查点 */
export function easeInOutCubic(t) {
  const k = clamp(t, 0, 1);
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}

/**
 * 计算「手」的位置：从肩部指向光标，超过臂长时钳制在臂长末端。
 * taut=true 表示光标超出臂长，手臂已拉满（臂长有限的即时反馈）。
 */
export function computeHand(shoulder, cursor, armLength = ARM_LENGTH) {
  const dx = cursor.x - shoulder.x;
  const dy = cursor.y - shoulder.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= armLength || dist === 0) {
    return { x: cursor.x, y: cursor.y, dist, taut: false };
  }
  const k = armLength / dist;
  return { x: shoulder.x + dx * k, y: shoulder.y + dy * k, dist, taut: true };
}

/** 岩点是否在臂长范围内（从肩部到岩点中心） */
export function holdInReach(shoulder, hold, armLength = ARM_LENGTH) {
  return Math.hypot(hold.x - shoulder.x, hold.y - shoulder.y) <= armLength;
}

/** 距离光标最近且未被使用的岩点（用于「太远 / 够不到」提示），没有则返回 null */
export function nearestHold(holds, cursor, radius = GRAB_RADIUS) {
  let best = null;
  let bestDist = Infinity;
  for (const hold of holds) {
    if (hold.used) continue;
    const d = Math.hypot(hold.x - cursor.x, hold.y - cursor.y);
    if (d <= radius && d < bestDist) {
      best = hold;
      bestDist = d;
    }
  }
  return best;
}

/**
 * 选择当前可抓的岩点：未被使用 + 在臂长范围内 + 光标落在抓握半径内。
 * 多个候选时取离光标最近的一个；没有则返回 null。
 */
export function pickTargetHold(holds, shoulder, cursor, armLength = ARM_LENGTH, grabRadius = GRAB_RADIUS) {
  let best = null;
  let bestDist = Infinity;
  for (const hold of holds) {
    if (hold.used) continue;
    if (!holdInReach(shoulder, hold, armLength)) continue;
    const d = Math.hypot(hold.x - cursor.x, hold.y - cursor.y);
    if (d <= grabRadius && d < bestDist) {
      best = hold;
      bestDist = d;
    }
  }
  return best;
}

/** 两个 AABB 是否相交（x, y 为左上角） */
export function aabbOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

/** 结算分 = 勋章×100 + 剩余秒×15 − 滑落×60（不为负） */
export function calcScore(medals, timeLeft, slips) {
  const m = Math.max(0, Math.floor(medals));
  const s = Math.max(0, Math.floor(timeLeft));
  const k = Math.max(0, Math.floor(slips));
  return Math.max(0, m * 100 + s * 15 - k * 60);
}

/** 星级：1★ 完成、2★ ≥450、3★ ≥900 且滑落 ≤2；未完成 0★ */
export function calcStars(score, slips, completed) {
  if (!completed) return 0;
  if (score >= 900 && slips <= 2) return 3;
  if (score >= 450) return 2;
  return 1;
}
