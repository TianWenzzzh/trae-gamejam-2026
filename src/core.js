/**
 * core.js — 纯函数工具（无 DOM、无全局状态，可被 node --test 直接测试）
 */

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
