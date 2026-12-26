import test from "node:test";
import assert from "node:assert/strict";
import {
  ARM_LENGTH,
  GRAB_RADIUS,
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
  RESPAWN_INVULN,
  FAILURE_MERGE_WINDOW,
  failureCopy,
  mergeFailureCallout,
  tickInvulnerability,
  ARM_SKILL_MULT,
  PACK_RADIUS,
  effectiveArmLength,
  pickTargetPack,
} from "../climb-core.js";

test("缓动函数端点正确且单调", () => {
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(1), 1);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.ok(easeOutCubic(0.5) > 0.5);
  assert.equal(easeOutCubic(-2), 0);
  assert.equal(easeOutCubic(3), 1);
});

test("formatElapsed 输出 m:ss.d", () => {
  assert.equal(formatElapsed(0), "0:00.0");
  assert.equal(formatElapsed(12.34), "0:12.3");
  assert.equal(formatElapsed(65.5), "1:05.5");
  assert.equal(formatElapsed(-4), "0:00.0");
  assert.equal(formatElapsed(Number.NaN), "0:00.0");
});

test("computeHand 在臂长内跟随光标，超出则钳制在臂长末端", () => {
  const shoulder = { x: 100, y: 100 };
  const near = computeHand(shoulder, { x: 150, y: 100 }, 100);
  assert.equal(near.x, 150);
  assert.equal(near.y, 100);
  assert.equal(near.taut, false);

  const far = computeHand(shoulder, { x: 400, y: 100 }, 100);
  assert.ok(Math.abs(Math.hypot(far.x - 100, far.y - 100) - 100) < 1e-9);
  assert.ok(Math.abs(far.x - 200) < 1e-9);
  assert.equal(far.taut, true);
});

test("holdInReach 以臂长为界（相切算可及）", () => {
  const shoulder = { x: 0, y: 0 };
  assert.equal(holdInReach(shoulder, { x: ARM_LENGTH, y: 0 }), true);
  assert.equal(holdInReach(shoulder, { x: ARM_LENGTH + 1, y: 0 }), false);
  assert.equal(holdInReach(shoulder, { x: 0, y: -ARM_LENGTH }), true);
});

test("pickTargetHold 需要同时满足臂长范围、光标瞄准与未使用", () => {
  const shoulder = { x: 0, y: 0 };
  const holds = [
    { id: "A", x: 0, y: -100, used: false },
    { id: "B", x: 0, y: -300, used: false },
    { id: "C", x: 60, y: -90, used: true },
  ];
  // 在范围内且光标命中
  assert.equal(pickTargetHold(holds, shoulder, { x: 5, y: -95 }, ARM_LENGTH, GRAB_RADIUS)?.id, "A");
  // 光标离岩点太远
  assert.equal(pickTargetHold(holds, shoulder, { x: 80, y: -95 }, ARM_LENGTH, GRAB_RADIUS), null);
  // 在范围内但已使用
  assert.equal(pickTargetHold(holds, shoulder, { x: 60, y: -90 }, ARM_LENGTH, GRAB_RADIUS), null);
  // 光标命中但超出臂长（B 距离 300 > 168）
  assert.equal(pickTargetHold(holds, shoulder, { x: 0, y: -300 }, ARM_LENGTH, GRAB_RADIUS), null);
});

test("pickTargetHold 多个候选时取离光标最近的岩点", () => {
  const shoulder = { x: 0, y: 0 };
  const holds = [
    { id: "A", x: -20, y: -90, used: false },
    { id: "B", x: 20, y: -90, used: false },
  ];
  assert.equal(pickTargetHold(holds, shoulder, { x: -12, y: -90 }, ARM_LENGTH, GRAB_RADIUS)?.id, "A");
  assert.equal(pickTargetHold(holds, shoulder, { x: 14, y: -90 }, ARM_LENGTH, GRAB_RADIUS)?.id, "B");
});

test("nearestHold 只在抓握半径内返回未使用岩点", () => {
  const holds = [
    { id: "A", x: 0, y: 0, used: true },
    { id: "B", x: 100, y: 0, used: false },
  ];
  assert.equal(nearestHold(holds, { x: 0, y: 0 }, GRAB_RADIUS), null);
  assert.equal(nearestHold(holds, { x: 100, y: 20 }, GRAB_RADIUS)?.id, "B");
  assert.equal(nearestHold(holds, { x: 100, y: 80 }, GRAB_RADIUS), null);
});

test("aabbOverlap 矩形相交检测", () => {
  assert.equal(aabbOverlap(0, 0, 10, 10, 5, 5, 10, 10), true);
  assert.equal(aabbOverlap(0, 0, 10, 10, 10, 0, 10, 10), false);
  assert.equal(aabbOverlap(0, 0, 10, 10, 2, 2, 3, 3), true);
});

test("computeMedals 未登顶全灭，零滑落零抓空且够快则全亮", () => {
  const none = computeMedals({ finished: false, falls: 0, whiffs: 0, elapsed: 10 });
  assert.equal(none.length, 4);
  assert.ok(none.every((medal) => !medal.earned));

  const all = computeMedals({ finished: true, falls: 0, whiffs: 0, elapsed: SPEED_TARGET });
  assert.ok(all.every((medal) => medal.earned));

  const withFall = computeMedals({ finished: true, falls: 1, whiffs: 0, elapsed: 10 });
  assert.equal(withFall.find((m) => m.id === "summit").earned, true);
  assert.equal(withFall.find((m) => m.id === "no-fall").earned, false);
  assert.equal(withFall.find((m) => m.id === "no-whiff").earned, true);
  assert.equal(withFall.find((m) => m.id === "speed").earned, true);

  const slow = computeMedals({ finished: true, falls: 0, whiffs: 2, elapsed: SPEED_TARGET + 0.1 });
  assert.equal(slow.find((m) => m.id === "no-whiff").earned, false);
  assert.equal(slow.find((m) => m.id === "speed").earned, false);
});

test("failureCopy 区分抓空与滑落文案", () => {
  const whiff = failureCopy("whiff");
  const fall = failureCopy("fall");
  assert.equal(whiff.title, "手没接住！");
  assert.equal(fall.title, "腿没蹬上！");
  assert.notEqual(whiff.title, fall.title);
  assert.notEqual(whiff.hint, fall.hint);
  assert.ok(fall.hint.includes("-3 秒"));
});

test("mergeFailureCallout 合并连续同类失败、不同类型另起一条", () => {
  const first = mergeFailureCallout(null, "whiff", 1);
  assert.equal(first.count, 1);
  assert.equal(first.title, "手没接住！");
  assert.equal(first.at, 1);

  // 合并窗口内连续同类失败：只累加次数，不新增提示
  const second = mergeFailureCallout(first, "whiff", 2.1);
  assert.equal(second.count, 2);
  assert.equal(second.at, 2.1);
  assert.equal(second.title, "手没接住！");

  // 超过合并窗口：重新从 1 计数
  const late = mergeFailureCallout(second, "whiff", 2.1 + FAILURE_MERGE_WINDOW + 0.01);
  assert.equal(late.count, 1);

  // 不同类型互不合并
  const other = mergeFailureCallout(first, "fall", 1.1);
  assert.equal(other.kind, "fall");
  assert.equal(other.count, 1);
  assert.equal(other.title, "腿没蹬上！");

  // 合并时可更新副提示（例如「够不到」细节）
  const detail = mergeFailureCallout(first, "whiff", 1.2, { hint: "P2 · 够不到 · 臂长有限" });
  assert.equal(detail.count, 2);
  assert.equal(detail.hint, "P2 · 够不到 · 臂长有限");
});

test("tickInvulnerability 保护倒计时只减不增且不低于 0", () => {
  assert.equal(RESPAWN_INVULN, 1);
  assert.ok(Math.abs(tickInvulnerability(RESPAWN_INVULN, 0.4) - 0.6) < 1e-9);
  assert.equal(tickInvulnerability(0.2, 0.5), 0);
  assert.equal(tickInvulnerability(1, -1), 1);
});

test("effectiveArmLength 未持长臂为原臂长，持有后为 1.35 倍", () => {
  assert.equal(ARM_SKILL_MULT, 1.35);
  assert.equal(effectiveArmLength(false), ARM_LENGTH);
  assert.equal(effectiveArmLength(), ARM_LENGTH);
  assert.ok(Math.abs(effectiveArmLength(true) - ARM_LENGTH * 1.35) < 1e-9);

  // 原来够不到的岩点（距离 200），持有长臂后进入可抓范围
  const shoulder = { x: 0, y: 0 };
  const hold = { id: "X", x: 0, y: -200, used: false };
  const cursor = { x: 0, y: -200 };
  assert.equal(pickTargetHold([hold], shoulder, cursor, effectiveArmLength(false), GRAB_RADIUS), null);
  assert.equal(pickTargetHold([hold], shoulder, cursor, effectiveArmLength(true), GRAB_RADIUS)?.id, "X");
});

test("pickTargetPack 只返回半径内最近的未拾取技能包", () => {
  const packs = [
    { id: "long-arm", x: 1350, y: 1195, picked: false },
    { id: "double-jump", x: 2200, y: 545, picked: false },
    { id: "used", x: 1360, y: 1195, picked: true },
  ];
  assert.equal(pickTargetPack(packs, { x: 1350, y: 1195 })?.id, "long-arm");
  assert.equal(pickTargetPack(packs, { x: 1350 + PACK_RADIUS, y: 1195 })?.id, "long-arm");
  assert.equal(pickTargetPack(packs, { x: 1350 + PACK_RADIUS + 1, y: 1195 }), null);
  assert.equal(pickTargetPack(packs, { x: 2200, y: 545 })?.id, "double-jump");
  // 已拾取的不再命中
  assert.equal(pickTargetPack([{ id: "used", x: 1360, y: 1195, picked: true }], { x: 1360, y: 1195 }), null);
  assert.equal(pickTargetPack(packs, { x: 0, y: 0 }), null);
});
