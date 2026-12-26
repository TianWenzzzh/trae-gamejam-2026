import test from "node:test";
import assert from "node:assert/strict";
import {
  CHARACTER_ACTIONS,
  CHARACTER_HEIGHT,
  PIXEL_COLORS,
  PIXEL_FONT,
  PIXEL_GRID,
  SKIN_COLOR_KEYS,
  SKIN_IDS,
  TRAE_SKINS,
  TraeCharacter,
  buildTraeFrame,
  drawTraeCharacter,
  normalizeAction,
  resolveAction,
  resolveSkin,
} from "../src/trae-character.js";

const G = PIXEL_GRID;
/** 帧内某个颜色编号的像素数量（可限定矩形区域） */
function countColor(pixels, color, x0 = 0, y0 = 0, x1 = G, y1 = G) {
  let count = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      if (pixels[y * G + x] === color) count += 1;
    }
  }
  return count;
}
function regionPixels(pixels, x0, y0, x1, y1) {
  let count = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      if (pixels[y * G + x]) count += 1;
    }
  }
  return count;
}
function boundingBox(pixels) {
  let minX = G;
  let minY = G;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < G; y += 1) {
    for (let x = 0; x < G; x += 1) {
      if (!pixels[y * G + x]) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return { minX, minY, maxX, maxY };
}
function rowMeanX(pixels, y) {
  let sum = 0;
  let count = 0;
  for (let x = 0; x < G; x += 1) {
    if (pixels[y * G + x]) {
      sum += x;
      count += 1;
    }
  }
  return count ? sum / count : Number.NaN;
}
/** 采集旗面上 TRAE 文字（screen 色）的归一化 15×5 位图，用来验证镜像后文字仍然正向 */
function flagTextBitmap(frame) {
  const pts = [];
  for (let y = 3; y <= 7; y += 1) {
    for (let x = 0; x < G; x += 1) {
      if (frame.pixels[y * G + x] === PIXEL_COLORS.screen) pts.push([x, y]);
    }
  }
  assert.ok(pts.length > 20, "旗面应绘制 TRAE 像素字");
  const minX = Math.min(...pts.map((p) => p[0]));
  const maxX = Math.max(...pts.map((p) => p[0]));
  assert.equal(maxX - minX + 1, 15, "TRAE 四个 3×5 字母 + 3 个 1px 字距应正好占 15px");
  const bitmap = Array.from({ length: 5 }, () => Array(15).fill(false));
  for (const [x, y] of pts) bitmap[y - 3][x - minX] = true;
  return { minX, maxX, bitmap };
}

/** 假 Canvas 2D 上下文：验证绘制走的是纯像素块路线（无渐变 / 无描边） */
function createStubContext() {
  const state = {
    globalAlpha: 1,
    lineWidth: 1,
    fillStyle: "#000",
    strokeStyle: "#000",
    imageSmoothingEnabled: true,
  };
  const calls = [];
  const methods = {
    fillRect(x, y, w, h) {
      calls.push({ name: "fillRect", fill: state.fillStyle, alpha: state.globalAlpha, x, y, w, h });
    },
    createLinearGradient() {
      calls.push({ name: "createLinearGradient" });
      return { addColorStop() {} };
    },
    createRadialGradient() {
      calls.push({ name: "createRadialGradient" });
      return { addColorStop() {} };
    },
  };
  return new Proxy(state, {
    get(target, prop) {
      if (prop === "calls") return calls;
      if (prop in target) return target[prop];
      if (prop in methods) return methods[prop];
      return (...args) => {
        calls.push({ name: String(prop), argc: args.length });
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
}

test("模块导出 40×40 像素网格、6 色槽位、3 套皮肤与 6 种动作", () => {
  assert.equal(PIXEL_GRID, 40);
  assert.equal(CHARACTER_HEIGHT, 40);
  assert.deepEqual([...CHARACTER_ACTIONS], ["idle", "run", "jump", "fall", "hit", "cheer"]);
  assert.deepEqual([...SKIN_IDS], ["hero", "barista", "scout"]);
  assert.deepEqual([...SKIN_COLOR_KEYS], ["paper", "shade", "screen", "primary", "secondary", "highlight"]);
  assert.deepEqual(Object.keys(PIXEL_COLORS), [...SKIN_COLOR_KEYS]);
  assert.deepEqual(Object.values(PIXEL_COLORS), [1, 2, 3, 4, 5, 6]);
  assert.ok(Object.isFrozen(TRAE_SKINS));
  assert.ok(Object.isFrozen(CHARACTER_ACTIONS));
  assert.ok(Object.isFrozen(PIXEL_FONT));
  for (const ch of ["T", "R", "A", "E"]) {
    assert.equal(PIXEL_FONT[ch].length, 5);
    for (const row of PIXEL_FONT[ch]) assert.equal(row.length, 3);
  }
});

test("每套皮肤严格收敛到 6 色色板，装备 / 机壳参数各不相同", () => {
  for (const id of SKIN_IDS) {
    const skin = TRAE_SKINS[id];
    assert.deepEqual(Object.keys(skin.palette).sort(), [...SKIN_COLOR_KEYS].sort());
    for (const key of SKIN_COLOR_KEYS) {
      assert.match(skin.palette[key], /^#[0-9a-f]{6}$/i, `${id}.${key}`);
    }
    const unique = new Set(Object.values(skin.palette).map((v) => v.toLowerCase()));
    assert.equal(unique.size, 6, `${id} 应正好使用 6 种颜色`);
    assert.ok(skin.tagline.length > 0);
    assert.ok(skin.accent.startsWith("#"));
  }
  assert.deepEqual(SKIN_IDS.map((id) => TRAE_SKINS[id].gear), ["badge", "coffee", "flag"]);
  // 主角白机壳、咖啡师奶白机壳、旗手炭黑机壳
  assert.equal(TRAE_SKINS.hero.shell, "paper");
  assert.equal(TRAE_SKINS.barista.shell, "paper");
  assert.equal(TRAE_SKINS.scout.shell, "primary");
  assert.notEqual(TRAE_SKINS.hero.palette.paper, TRAE_SKINS.barista.palette.paper);
  assert.notEqual(TRAE_SKINS.hero.palette.primary, TRAE_SKINS.barista.palette.primary);
  // 旗手用红围巾 + 绿旗，咖啡师保留咖啡棕与暖黄，主角保留蓝袖与暖黄眼光
  assert.equal(TRAE_SKINS.scout.palette.secondary, "#E43B32");
  assert.equal(TRAE_SKINS.scout.palette.highlight, "#8CDB3E");
  assert.equal(TRAE_SKINS.barista.palette.secondary, "#7A4A2A");
  assert.equal(TRAE_SKINS.hero.palette.primary, "#2F8FE8");
});

test("resolveSkin 支持 id、自定义色板对象，未知 id / 非法对象抛错", () => {
  assert.equal(resolveSkin("hero"), TRAE_SKINS.hero);
  assert.equal(resolveSkin(), TRAE_SKINS.hero);
  const custom = { ...TRAE_SKINS.hero, id: "custom", palette: { ...TRAE_SKINS.hero.palette, primary: "#AA3377" } };
  assert.equal(resolveSkin(custom).palette.primary, "#AA3377");
  assert.throws(() => resolveSkin("unknown"), /未知的 Trae 皮肤/);
  assert.throws(() => resolveSkin(42), TypeError);
  assert.throws(() => resolveSkin({ palette: { paper: "#fff" } }), TypeError);
});

test("normalizeAction 与 resolveAction 覆盖运动到动作的映射", () => {
  assert.equal(normalizeAction("cheer"), "cheer");
  assert.equal(normalizeAction("dance"), "idle");
  assert.equal(normalizeAction(undefined), "idle");

  assert.equal(resolveAction(), "idle");
  assert.equal(resolveAction({ vx: 10, grounded: true }), "idle");
  assert.equal(resolveAction({ vx: 60, grounded: true }), "run");
  assert.equal(resolveAction({ vx: -60, grounded: true }), "run");
  assert.equal(resolveAction({ vx: 0, vy: -200, grounded: false }), "jump");
  assert.equal(resolveAction({ vx: 0, vy: 0, grounded: false }), "jump");
  assert.equal(resolveAction({ vx: 0, vy: 200, grounded: false }), "fall");
});

test("TraeCharacter 根据运动状态切换动作与朝向", () => {
  const hero = new TraeCharacter();
  assert.equal(hero.action, "idle");
  assert.equal(hero.facing, 1);

  assert.equal(hero.setMotion({ vx: 120, vy: 0, grounded: true }), "run");
  assert.equal(hero.facing, 1);
  assert.equal(hero.setMotion({ vx: -120, vy: 0, grounded: true }), "run");
  assert.equal(hero.facing, -1);
  assert.equal(hero.setMotion({ vx: 0, vy: 0, grounded: true }), "idle");
  assert.equal(hero.facing, -1);

  assert.equal(hero.setMotion({ vx: 0, vy: -300, grounded: false }), "jump");
  hero.update(0.1);
  assert.equal(hero.actionTime, 0.1);
  assert.equal(hero.setMotion({ vx: 0, vy: 300, grounded: false }), "fall");
  assert.equal(hero.actionTime, 0);
  assert.equal(hero.setMotion({ vx: 0, vy: 0, grounded: true }), "idle");
});

test("play 锁定一次性动作，结束后回到 idle，可被 setAction 取消", () => {
  const hero = new TraeCharacter();
  hero.play("hit");
  assert.equal(hero.action, "hit");
  assert.equal(hero.locked, true);
  assert.equal(hero.setMotion({ vx: 120, grounded: true }), "hit");
  for (let i = 0; i < 4; i += 1) hero.update(0.1);
  assert.equal(hero.action, "hit");
  hero.update(0.1);
  assert.equal(hero.action, "idle");
  assert.equal(hero.locked, false);
  assert.equal(hero.actionTime, 0);

  hero.play("cheer", 1);
  hero.update(0.5);
  assert.equal(hero.action, "cheer");
  hero.setAction("run");
  assert.equal(hero.action, "run");
  assert.equal(hero.locked, false);

  hero.play("idle");
  assert.equal(hero.action, "idle");
  assert.equal(hero.locked, false);
});

test("update 对 dt 做上限保护，忽略非法值", () => {
  const hero = new TraeCharacter();
  hero.update(5);
  assert.equal(hero.time, 0.1);
  hero.update(-1);
  hero.update(Number.NaN);
  assert.equal(hero.time, 0.1);
});

test("buildTraeFrame 输出 40×40 像素缓冲，三套皮肤 × 六种动作 × 双朝向均只用调色板颜色", () => {
  for (const skin of SKIN_IDS) {
    const allowed = new Set(SKIN_COLOR_KEYS);
    for (const action of CHARACTER_ACTIONS) {
      for (const facing of [1, -1]) {
        const frame = buildTraeFrame({ skin, action, time: 0.42, actionTime: 0.16, facing });
        assert.equal(frame.width, 40);
        assert.equal(frame.height, 40);
        assert.equal(frame.pixels.length, 1600);
        assert.ok(frame.usedColors.length >= 3 && frame.usedColors.length <= 6, `${skin}/${action} 用色数量`);
        for (const key of frame.usedColors) assert.ok(allowed.has(key));
        for (const value of frame.pixels) assert.ok(Number.isInteger(value) && value >= 0 && value <= 6);
        assert.deepEqual(buildTraeFrame({ skin, action, time: 0.42, actionTime: 0.16, facing }).pixels, frame.pixels, "同一输入应可复现");
      }
    }
  }
});

test("造型只保留正面头部 + 两侧手臂，不绘制躯干 / 裤子 / 腿", () => {
  for (const skin of SKIN_IDS) {
    const frame = buildTraeFrame({ skin, action: "idle", time: 0, facing: 1 });
    // 底部中央到左侧（原本躯干 / 腿的位置）保持透明
    assert.equal(regionPixels(frame.pixels, 8, 36, 17, 40), 0, `${skin} 不应有腿或躯干像素`);
    assert.ok(regionPixels(frame.pixels, 0, 10, 6, 40) > 0, `${skin} 应有左侧手臂`);
    assert.ok(regionPixels(frame.pixels, 34, 10, 40, 40) > 0, `${skin} 应有右侧手臂 / 装备`);
    // 头部机壳在屏幕外框位置有像素
    assert.ok(frame.pixels[14 * G + 8] !== 0, `${skin} 应绘制显示器机壳`);
    // 屏幕中间是深色屏幕
    assert.equal(frame.pixels[16 * G + 19], PIXEL_COLORS.screen, `${skin} 屏幕应为深色`);
    // 整体包围盒不超出 40×40，且宽度主要由头部 + 双臂撑开
    const box = boundingBox(frame.pixels);
    assert.ok(box.minX >= 0 && box.maxX <= 39 && box.minY >= 0 && box.maxY <= 39);
    assert.ok(box.maxX - box.minX >= 32, "双臂应从头部两侧伸出");
  }
});

test("idle：呼吸起伏 1px，且约每 3.4 秒眨眼一次", () => {
  const rest = buildTraeFrame({ skin: "hero", action: "idle", time: 0 });
  const inhale = buildTraeFrame({ skin: "hero", action: "idle", time: 0.65 });
  assert.equal(boundingBox(inhale.pixels).minY, boundingBox(rest.pixels).minY - 1, "吸气帧整体上移 1px");
  assert.notDeepEqual(inhale.pixels, rest.pixels);

  // time = 3.25 落在眨眼窗口（3.18..3.4），眼睛中段像素应闭合消失
  const open = buildTraeFrame({ skin: "hero", action: "idle", time: 1 });
  const blink = buildTraeFrame({ skin: "hero", action: "idle", time: 3.25 });
  assert.equal(open.pixels[19 * G + 14], PIXEL_COLORS.paper);
  // 眨眼发生在呼吸上提 1px 的帧：眼睛中段变回屏幕色，眼线落在下一行
  assert.equal(blink.pixels[19 * G + 14], PIXEL_COLORS.screen);
  assert.equal(blink.pixels[20 * G + 14], PIXEL_COLORS.paper, "闭眼保留 1px 眼线");
});

test("run：前倾错切 + 双臂交替摆动 + 上下颠动（无腿）", () => {
  const skin = TRAE_SKINS.hero;
  // time = 0.1083 时 phase ≈ π/2：右手抬起、左手下摆；time = 0.325 时相反
  const rightUp = buildTraeFrame({ skin: "hero", action: "run", time: 0.1083 });
  const leftUp = buildTraeFrame({ skin: "hero", action: "run", time: 0.3249 });
  assert.notDeepEqual(rightUp.pixels, leftUp.pixels);

  // 左手在最左 6 列的最低像素：下摆时到 row 35 左右，抬起时到 row 27 左右
  const leftBottom = (frame) => {
    let maxY = -1;
    for (let y = 0; y < G; y += 1) for (let x = 0; x < 6; x += 1) if (frame.pixels[y * G + x]) maxY = Math.max(maxY, y);
    return maxY;
  };
  assert.ok(leftBottom(rightUp) - leftBottom(leftUp) >= 6, "左臂应在上下两个档位间交替");
  // 右手在最右区域（x 35..39，避开摆动中的胸牌右缘）的底部位置也应对调
  const rightBottom = (frame) => {
    let maxY = -1;
    for (let y = 0; y < G; y += 1) for (let x = 35; x < G; x += 1) if (frame.pixels[y * G + x]) maxY = Math.max(maxY, y);
    return maxY;
  };
  assert.ok(rightBottom(leftUp) - rightBottom(rightUp) >= 5, "右臂应反向摆动");

  // 前倾：上半部整体比下半部更靠前（均值 X 更大）
  assert.ok(rowMeanX(rightUp.pixels, 12) > rowMeanX(rightUp.pixels, 28) + 1, "run 应明显前倾");
  // 未启用前倾的 idle 同一位置不应出现倾斜
  const idle = buildTraeFrame({ skin: "hero", action: "idle", time: 0 });
  assert.ok(Math.abs(rowMeanX(idle.pixels, 12) - rowMeanX(idle.pixels, 28)) < 2.5);
  // 颠动：相邻半周期 bobY 不同，帧像素不同
  const bounceA = buildTraeFrame({ skin: "hero", action: "run", time: 0.05 });
  const bounceB = buildTraeFrame({ skin: "hero", action: "run", time: 0.16 });
  assert.notDeepEqual(bounceA.pixels, bounceB.pixels);
  assert.equal(skin.gear, "badge");
});

test("jump / fall：抬臂与展臂姿态可区分", () => {
  const jump = buildTraeFrame({ skin: "hero", action: "jump", time: 0.2 });
  const fall = buildTraeFrame({ skin: "hero", action: "fall", time: 0.2 });
  assert.notDeepEqual(jump.pixels, fall.pixels);
  // 跳跃：左上角（手臂上举区）有像素；下落：左臂在更低的位置展开
  assert.ok(regionPixels(jump.pixels, 0, 13, 6, 20) > 0, "jump 手臂应举高");
  assert.equal(regionPixels(fall.pixels, 0, 13, 6, 20), 0, "fall 手臂不应举到头顶");
  assert.ok(regionPixels(fall.pixels, 0, 20, 6, 28) > 0, "fall 手臂应向外展开");
  assert.ok(boundingBox(jump.pixels).minY < boundingBox(fall.pixels).minY, "jump 整体上提 1px");
  // 落回地面后动作计时重置由控制器负责，这里只验证不同帧可复现
  assert.deepEqual(buildTraeFrame({ skin: "hero", action: "fall", time: 0.2 }).pixels, fall.pixels);
});

test("hit / cheer：X 眼与像素笑眼可区分，且帧与 idle 不同", () => {
  const idle = buildTraeFrame({ skin: "hero", action: "idle", time: 1.2 });
  // 用没有横向抖动 / 弹跳的帧取值，避免整体位移影响像素坐标
  const hit = buildTraeFrame({ skin: "hero", action: "hit", time: 0.4 });
  const hitShake = buildTraeFrame({ skin: "hero", action: "hit", time: 0.12 });
  const cheer = buildTraeFrame({ skin: "hero", action: "cheer", time: 0 });
  assert.notDeepEqual(hit.pixels, idle.pixels);
  assert.notDeepEqual(cheer.pixels, idle.pixels);
  assert.notDeepEqual(hit.pixels, cheer.pixels);

  // X 眼：左眼左上角 (12,19) 为纸白；普通菱形眼该位置是发光描边
  assert.equal(hit.pixels[19 * G + 12], PIXEL_COLORS.paper);
  assert.notEqual(idle.pixels[19 * G + 12], PIXEL_COLORS.paper);
  // 笑眼：眼睛中心 (14,21) 不再是纸白；菱形眼中心为纸白
  assert.equal(idle.pixels[21 * G + 14], PIXEL_COLORS.paper);
  assert.equal(cheer.pixels[21 * G + 14], PIXEL_COLORS.screen);
  assert.equal(cheer.pixels[21 * G + 11], PIXEL_COLORS.paper, "笑眼两端保留纸白像素");
  // hit 的横向抖动：随时间横移，帧像素不同
  assert.notDeepEqual(hitShake.pixels, hit.pixels);
});

test("三套皮肤用色板与像素装备区分：胸牌 / 咖啡杯 / TRAE 旗", () => {
  const frames = Object.fromEntries(SKIN_IDS.map((id) => [id, buildTraeFrame({ skin: id, action: "idle", time: 0 })]));
  for (const id of SKIN_IDS) {
    assert.equal(frames[id].usedColors.length, 6, `${id} 待机帧应完整使用 6 色色板`);
    assert.deepEqual([...frames[id].usedColors].sort(), [...SKIN_COLOR_KEYS].sort());
  }
  // 主角：胸牌区域（x17..33, y32..39）有纸白卡面与 secondary 字块
  assert.ok(countColor(frames.hero.pixels, PIXEL_COLORS.paper, 17, 32, 34, 40) > 40);
  assert.ok(countColor(frames.hero.pixels, PIXEL_COLORS.secondary, 18, 33, 33, 38) > 20);
  assert.ok(countColor(frames.hero.pixels, PIXEL_COLORS.primary, 18, 32, 33, 33) >= 12, "胸牌应有蓝色顶条（中间 2px 被挂扣压住）");
  // 咖啡师：右侧有整只 6×9 咖啡杯（secondary 杯套 + highlight 小星）
  assert.ok(countColor(frames.barista.pixels, PIXEL_COLORS.secondary, 34, 31, 40, 34) >= 6, "咖啡杯应有牛皮纸杯套");
  assert.ok(countColor(frames.barista.pixels, PIXEL_COLORS.highlight, 34, 31, 40, 34) >= 1, "杯套上应有暖黄像素星");
  assert.ok(countColor(frames.barista.pixels, PIXEL_COLORS.paper, 34, 27, 40, 40) > 20, "咖啡杯应有奶白杯盖与杯身");
  // 旗手：红围巾在下巴一带，绿旗 + 深色字在上方
  assert.ok(countColor(frames.scout.pixels, PIXEL_COLORS.secondary, 6, 30, 34, 36) > 60, "应绘制红围巾带");
  assert.ok(countColor(frames.scout.pixels, PIXEL_COLORS.highlight, 17, 1, 34, 11) > 80, "应绘制像素绿旗（扣除 TRAE 字模后仍应占满旗面）");
  assert.ok(countColor(frames.scout.pixels, PIXEL_COLORS.screen, 17, 3, 34, 8) > 20, "旗面应有 TRAE 深色像素字");
  // 三套待机帧互不相同
  const hashes = new Set(SKIN_IDS.map((id) => Buffer.from(frames[id].pixels).toString("base64")));
  assert.equal(hashes.size, 3);
});

test("朝向翻转：整帧水平镜像，但旗面 TRAE 像素字保持正向可读", () => {
  const heroRight = buildTraeFrame({ skin: "hero", action: "idle", time: 0, facing: 1 });
  const heroLeft = buildTraeFrame({ skin: "hero", action: "idle", time: 0, facing: -1 });
  for (let y = 0; y < G; y += 1) {
    for (let x = 0; x < G; x += 1) {
      assert.equal(heroLeft.pixels[y * G + (G - 1 - x)], heroRight.pixels[y * G + x], `主角镜像像素 (${x},${y})`);
    }
  }

  const scoutRight = buildTraeFrame({ skin: "scout", action: "idle", time: 0, facing: 1 });
  const scoutLeft = buildTraeFrame({ skin: "scout", action: "idle", time: 0, facing: -1 });
  const rightText = flagTextBitmap(scoutRight);
  const leftText = flagTextBitmap(scoutLeft);
  assert.ok(rightText.minX >= 17, "朝右时文字在旗面右侧");
  assert.ok(leftText.maxX <= 22, "朝左时文字随旗面移到左侧");
  assert.deepEqual(leftText.bitmap, rightText.bitmap, "镜像后 TRAE 字模应保持正向，不能逐字反过来");
  assert.notDeepEqual(scoutLeft.pixels, scoutRight.pixels);
});

test("自定义 6 色色板对象可直接驱动换色（一套骨架换色）", () => {
  const custom = {
    id: "mint",
    name: "薄荷",
    gear: "badge",
    palette: {
      paper: "#F2FFF8",
      shade: "#B8D8CC",
      screen: "#1C2A28",
      primary: "#2CC9A0",
      secondary: "#136B5C",
      highlight: "#FFE27A",
    },
  };
  const resolved = resolveSkin(custom);
  assert.equal(resolved.shell, "paper");
  assert.equal(resolved.eyeGlow, "highlight");
  assert.equal(resolved.accent, "#2CC9A0");
  const frame = buildTraeFrame({ skin: custom, action: "idle", time: 0 });
  assert.ok(frame.usedColors.length <= 6);
  assert.ok(frame.usedColors.includes("primary"));
  // 像素索引骨架与 hero 相同，但映射到自定义色板后每个用色的实际颜色都变了
  const heroFrame = buildTraeFrame({ skin: "hero", action: "idle", time: 0 });
  assert.deepEqual(frame.usedColors, heroFrame.usedColors, "换色复用同一套像素索引");
  const customColors = frame.usedColors.map((key) => custom.palette[key]);
  const heroColors = heroFrame.usedColors.map((key) => TRAE_SKINS.hero.palette[key]);
  assert.notDeepEqual(customColors, heroColors);
  assert.equal(customColors.length, 6);
});

test("drawTraeCharacter 走纯像素块绘制：无渐变、无描边、只用色板颜色", () => {
  for (const skinId of SKIN_IDS) {
    const skin = TRAE_SKINS[skinId];
    const paletteValues = new Set(Object.values(skin.palette));
    for (const action of CHARACTER_ACTIONS) {
      for (const facing of [1, -1]) {
        const ctx = createStubContext();
        drawTraeCharacter(ctx, {
          skin: skinId,
          action,
          time: 0.42,
          actionTime: 0.14,
          facing,
          x: 200,
          y: 300,
          scale: 4,
          shadow: false,
        });
        const rectCalls = ctx.calls.filter((c) => c.name === "fillRect");
        assert.ok(rectCalls.length > 200, `${skinId}/${action}/${facing} 应有足够多的像素 fillRect`);
        for (const call of rectCalls) {
          assert.ok(paletteValues.has(call.fill), `fillStyle 必须来自 6 色色板，发现 ${call.fill}`);
          assert.ok(call.w === 4 && call.h === 4, "逻辑像素应放大为 4×4 的整数像素块（最近邻）");
        }
        const allowed = new Set(["fillRect", "save", "restore"]);
        for (const call of ctx.calls) {
          assert.ok(allowed.has(call.name), `像素绘制不应调用 ${call.name}（无渐变 / 无描边 / 无矢量路径）`);
        }
      }
    }
  }
});

test("drawTraeCharacter 参数校验、阴影开关与 TraeCharacter.draw 桥接", () => {
  assert.throws(() => drawTraeCharacter(null, {}), TypeError);
  assert.throws(() => drawTraeCharacter({}, {}), TypeError);
  assert.throws(() => drawTraeCharacter(createStubContext(), { skin: "nope" }), /未知的 Trae 皮肤/);

  const withShadow = createStubContext();
  drawTraeCharacter(withShadow, { skin: "hero", action: "idle", x: 200, y: 300, scale: 4 });
  const withoutShadow = createStubContext();
  drawTraeCharacter(withoutShadow, { skin: "hero", action: "idle", x: 200, y: 300, scale: 4, shadow: false });
  assert.equal(withShadow.calls.filter((c) => c.name === "fillRect").length - withoutShadow.calls.filter((c) => c.name === "fillRect").length, 3, "像素投影应为 3 行色块");

  const scout = new TraeCharacter({ skin: "scout", action: "run", facing: -1, scale: 3 });
  const ctx = createStubContext();
  scout.draw(ctx, 50, 80, { shadow: false });
  const sizes = new Set(ctx.calls.filter((c) => c.name === "fillRect").map((c) => c.w));
  assert.deepEqual([...sizes], [3], "scale 应作为每个逻辑像素的边长传递");
});
