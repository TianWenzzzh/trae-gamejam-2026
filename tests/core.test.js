import test from "node:test";
import assert from "node:assert/strict";
import { clamp, lerp, circleHit, mulberry32, randomPoint, formatTime } from "../src/core.js";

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
