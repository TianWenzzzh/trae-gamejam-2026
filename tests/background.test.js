import test from "node:test";
import assert from "node:assert/strict";
import {
  BG_WIDTH,
  BG_HEIGHT,
  BG_PALETTE,
  BG_RIDGES,
  BG_LEDGES,
  bayer,
  ridgeY,
  rockSurfaceY,
} from "../src/background.js";

test("背景模块：逻辑分辨率 960×540", () => {
  assert.equal(BG_WIDTH, 960);
  assert.equal(BG_HEIGHT, 540);
});

test("背景色板固定为 8 色，包含天空渐变端点 #3F9FE0 → #BFE4FF", () => {
  const colors = Object.values(BG_PALETTE);
  assert.equal(colors.length, 8);
  assert.equal(new Set(colors.map((c) => c.toUpperCase())).size, 8);
  assert.ok(colors.includes("#3F9FE0"));
  assert.ok(colors.includes("#BFE4FF"));
  for (const c of colors) assert.match(c, /^#[0-9A-F]{6}$/);
});

test("Bayer 抖动：8×8 周期、64 个阈值互不相同且落在 (0, 1)", () => {
  const seen = new Set();
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const v = bayer(x, y);
      assert.ok(v > 0 && v < 1);
      seen.add(v);
    }
  }
  assert.equal(seen.size, 64);
  assert.equal(bayer(3, 5), bayer(3 + 8, 5 + 16));
});

test("ridgeY：固定种子可复现、换种子有差异、结果取整且落在画面内", () => {
  const layer = { ...BG_RIDGES[2] };
  const xs = Array.from({ length: 96 }, (_, i) => i * 17);
  const a = xs.map((x) => ridgeY(x, layer));
  const b = xs.map((x) => ridgeY(x, layer));
  assert.deepEqual(a, b);
  const other = xs.map((x) => ridgeY(x, { ...layer, seed: layer.seed ^ 0x1234 }));
  assert.notDeepEqual(a, other);
  for (const y of a) {
    assert.ok(Number.isInteger(y));
    assert.ok(y > 160 && y < 420, `山脊 y=${y} 超出合理范围`);
  }
});

test("ridgeY：三层山脊越远越淡（远层平均更高、更靠上）", () => {
  const mean = (layer) => {
    let sum = 0;
    for (let x = 0; x < 1440; x += 12) sum += ridgeY(x, layer);
    return sum / 120;
  };
  const far = mean(BG_RIDGES[0]);
  const mid = mean(BG_RIDGES[1]);
  const near = mean(BG_RIDGES[2]);
  assert.ok(far < mid, `far=${far} 应高于 mid=${mid}`);
  assert.ok(mid < near, `mid=${mid} 应高于 near=${near}`);
});

test("ridgeY：横向平铺无缝（周期 1440 首尾一致）", () => {
  for (const layer of BG_RIDGES) {
    for (const x of [0, 13, 128, 640, 1023, 1439]) {
      assert.equal(ridgeY(x, layer), ridgeY(x + 1440, layer));
    }
  }
});

test("rockSurfaceY：三处攀爬台阶表面平整，可与平台对齐", () => {
  for (const ledge of BG_LEDGES) {
    const mid = Math.floor((ledge.x0 + ledge.x1) / 2);
    for (const x of [ledge.x0, mid, ledge.x1]) {
      assert.equal(rockSurfaceY(x), ledge.y, `台阶 ${ledge.id} 在 x=${x} 处应平整`);
    }
  }
  // 台阶从左下到右上逐级抬升
  assert.ok(BG_LEDGES[0].y > BG_LEDGES[1].y);
  assert.ok(BG_LEDGES[1].y > BG_LEDGES[2].y);
});

test("rockSurfaceY：岩石范围外返回 null，范围内返回整数", () => {
  assert.equal(rockSurfaceY(-10), null);
  assert.equal(rockSurfaceY(100), null);
  assert.equal(rockSurfaceY(BG_WIDTH + 420), null);
  for (let x = 428; x < 1380; x += 7) {
    const y = rockSurfaceY(x);
    assert.ok(Number.isInteger(y));
    assert.ok(y >= 330 && y <= 540);
  }
});
