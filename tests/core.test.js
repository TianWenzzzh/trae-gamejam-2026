import test from "node:test";
import assert from "node:assert/strict";
import {
  ARM_LENGTH,
  LONG_ARM_LENGTH,
  GRAB_RADIUS,
  clamp,
  lerp,
  circleHit,
  mulberry32,
  randomPoint,
  formatTime,
  jumpVelocity,
  easeOutCubic,
  easeInOutCubic,
  computeHand,
  holdInReach,
  nearestHold,
  pickTargetHold,
  aabbOverlap,
  calcScore,
  calcStars,
} from "../src/core.js";

test("clamp 把数值限制在区间内", () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(99, 0, 10), 10);
});

test("lerp 线性插值", () => {
  assert.equal(lerp(0, 10, 0), 0);
  assert.equal(lerp(0, 10, 0.5), 5);
  assert.equal(lerp(10, 20, 1), 20);
});

test("circleHit 圆碰撞检测（相切算命中）", () => {
  assert.equal(circleHit(0, 0, 5, 8, 0, 5), true);
  assert.equal(circleHit(0, 0, 5, 11, 0, 5), false);
  assert.equal(circleHit(0, 0, 10, 3, 4, 0), true);
});

test("mulberry32 同种子结果可复现且落在 [0, 1)", () => {
  const a = mulberry32(20261226);
  const b = mulberry32(20261226);
  for (let i = 0; i < 100; i += 1) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});

test("randomPoint 始终落在安全边距内", () => {
  const rng = mulberry32(7);
  for (let i = 0; i < 200; i += 1) {
    const p = randomPoint(rng, 960, 600, 48);
    assert.ok(p.x >= 48 && p.x <= 960 - 48);
    assert.ok(p.y >= 48 && p.y <= 600 - 48);
  }
});

test("formatTime 输出 m:ss", () => {
  assert.equal(formatTime(30), "0:30");
  assert.equal(formatTime(7.2), "0:08");
  assert.equal(formatTime(0), "0:00");
  assert.equal(formatTime(-5), "0:00");
  assert.equal(formatTime(65), "1:05");
});

test("jumpVelocity 反推起跳速度：跳高 64px / 重力 1600", () => {
  const v = jumpVelocity(64, 1600);
  assert.ok(Math.abs(v - Math.sqrt(2 * 64 * 1600)) < 1e-9);
  // 用 Verlet 积分模拟，最高点正好 64px
  let y = 0;
  let vy = -v;
  let minY = 0;
  const dt = 1 / 60;
  for (let i = 0; i < 60; i += 1) {
    y += vy * dt + 0.5 * 1600 * dt * dt;
    vy += 1600 * dt;
    minY = Math.min(minY, y);
  }
  assert.ok(Math.abs(-minY - 64) < 0.05);
});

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

test("臂长：基础 180，长臂 252", () => {
  assert.equal(ARM_LENGTH, 180);
  assert.equal(LONG_ARM_LENGTH, 252);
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
  // 长臂可以够到 252 内的岩点
  assert.equal(holdInReach(shoulder, { x: 240, y: 0 }, ARM_LENGTH), false);
  assert.equal(holdInReach(shoulder, { x: 240, y: 0 }, LONG_ARM_LENGTH), true);
});

test("pickTargetHold 需要同时满足臂长范围、光标瞄准与未使用", () => {
  const shoulder = { x: 0, y: 0 };
  const holds = [
    { id: "A", x: 0, y: -100, used: false },
    { id: "B", x: 0, y: -300, used: false },
    { id: "C", x: 60, y: -90, used: true },
  ];
  assert.equal(pickTargetHold(holds, shoulder, { x: 5, y: -95 }, ARM_LENGTH, GRAB_RADIUS)?.id, "A");
  assert.equal(pickTargetHold(holds, shoulder, { x: 80, y: -95 }, ARM_LENGTH, GRAB_RADIUS), null);
  assert.equal(pickTargetHold(holds, shoulder, { x: 60, y: -90 }, ARM_LENGTH, GRAB_RADIUS), null);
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

test("calcScore = 勋章×100 + 剩余秒×15 − 滑落×60，且不为负", () => {
  assert.equal(calcScore(8, 42.9, 0), 800 + 42 * 15);
  assert.equal(calcScore(5, 20, 2), 500 + 300 - 120);
  assert.equal(calcScore(0, 0, 3), 0);
  assert.equal(calcScore(1, 10, 0), 250);
});

test("calcStars：1★ 完成、2★ ≥450、3★ ≥900 且滑落 ≤2，未完成 0★", () => {
  assert.equal(calcStars(0, 0, false), 0);
  assert.equal(calcStars(1200, 0, false), 0);
  assert.equal(calcStars(0, 0, true), 1);
  assert.equal(calcStars(449, 0, true), 1);
  assert.equal(calcStars(450, 0, true), 2);
  assert.equal(calcStars(899, 5, true), 2);
  assert.equal(calcStars(900, 2, true), 3);
  assert.equal(calcStars(900, 3, true), 2);
  assert.equal(calcStars(1400, 2, true), 3);
});
