/**
 * climb-core.js — 「Trae 攀岩」手感原型的纯函数（无 DOM、无全局状态，可被 node --test 直接测试）
 */
import { clamp } from "./src/core.js";

/** 臂长：肩部到岩点的最大抓握距离（px） */
export const ARM_LENGTH = 168;
/** 抓握半径：光标离岩点中心多近算瞄准 */
export const GRAB_RADIUS = 42;
/** 极速勋章门槛（秒，含滑落罚时） */
export const SPEED_TARGET = 25;
/** 重生无敌时长（秒）：掉回检查点后免疫再次滑落/抓空 */
export const RESPAWN_INVULN = 1;
/** 连续同类失败提示的合并窗口（秒） */
export const FAILURE_MERGE_WINDOW = 1.2;
/** 技能包「长臂」：有效臂长倍率 */
export const ARM_SKILL_MULT = 1.35;
/** 技能包拾取半径（P2 准星离徽章中心多近算点中） */
export const PACK_RADIUS = 44;

/** 根据是否持有「长臂」技能计算 P2 有效臂长 */
export function effectiveArmLength(hasLongArm = false) {
  return ARM_LENGTH * (hasLongArm ? ARM_SKILL_MULT : 1);
}

/** 选择光标可拾取的技能包：未拾取 + 落在拾取半径内，多个候选取最近 */
export function pickTargetPack(packs, cursor, radius = PACK_RADIUS) {
  let best = null;
  let bestDist = Infinity;
  for (const pack of packs) {
    if (pack.picked) continue;
    const d = Math.hypot(pack.x - cursor.x, pack.y - cursor.y);
    if (d <= radius && d < bestDist) {
      best = pack;
      bestDist = d;
    }
  }
  return best;
}

/** 失败归因文案：whiff=抓空（P2 手没点到），fall=滑落（P1 腿没蹬上） */
export function failureCopy(kind) {
  if (kind === "whiff") {
    return { kind: "whiff", title: "手没接住！", hint: "P2 · 点准亮圈岩点" };
  }
  return { kind: "fall", title: "腿没蹬上！", hint: "P1 · 滑回检查点 -3 秒" };
}

/**
 * 合并连续同类失败提示：距上次同类失败不超过 window 秒时只累加次数并刷新时间，
 * 否则生成一条新提示；不同类型互不合并。
 */
export function mergeFailureCallout(prev, kind, now, { window = FAILURE_MERGE_WINDOW, hint = "" } = {}) {
  if (prev && prev.kind === kind && now - prev.at <= window) {
    return { ...prev, count: prev.count + 1, at: now, hint: hint || prev.hint };
  }
  const copy = failureCopy(kind);
  return { ...copy, hint: hint || copy.hint, count: 1, at: now };
}

/** 重生保护倒计时：只减不增，结果不小于 0 */
export function tickInvulnerability(remaining, dt) {
  return Math.max(0, remaining - Math.max(0, dt));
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

/** 把秒数格式化为 m:ss.d（向上/向下都按截断，负数按 0 处理） */
export function formatElapsed(seconds) {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  const whole = Math.floor(rest);
  const tenth = Math.floor((rest - whole) * 10);
  return `${m}:${String(whole).padStart(2, "0")}.${tenth}`;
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

/** 勋章占位定义（3–5 枚，原型阶段用 4 枚占位方块） */
export const MEDAL_DEFS = [
  { id: "summit", label: "登顶", desc: "抵达终点旗" },
  { id: "no-fall", label: "零滑落", desc: "全程没有滑回检查点" },
  { id: "no-whiff", label: "稳准手", desc: "没有抓空或够不到" },
  { id: "speed", label: "极速", desc: `用时不超过 ${SPEED_TARGET} 秒` },
];

/** 根据一局结算数据计算勋章是否点亮 */
export function computeMedals({ finished = false, falls = 0, whiffs = 0, elapsed = Infinity } = {}) {
  return MEDAL_DEFS.map((def) => {
    let earned = false;
    if (def.id === "summit") earned = Boolean(finished);
    else if (def.id === "no-fall") earned = Boolean(finished) && falls === 0;
    else if (def.id === "no-whiff") earned = Boolean(finished) && whiffs === 0;
    else if (def.id === "speed") earned = Boolean(finished) && elapsed <= SPEED_TARGET;
    return { ...def, earned };
  });
}
