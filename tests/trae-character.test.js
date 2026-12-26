import test from "node:test";
import assert from "node:assert/strict";
import {
  CHARACTER_ACTIONS,
  CHARACTER_HEIGHT,
  SKIN_COLOR_KEYS,
  SKIN_IDS,
  TRAE_SKINS,
  TraeCharacter,
  drawTraeCharacter,
  normalizeAction,
  resolveAction,
  resolveSkin,
} from "../src/trae-character.js";

/** 记录调用的假 Canvas 2D 上下文：让绘制分支在 Node 下也能完整跑一遍 */
function createStubContext() {
  const state = {
    globalAlpha: 1,
    lineWidth: 1,
    fillStyle: "#000",
    strokeStyle: "#000",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    lineCap: "butt",
    lineJoin: "miter",
    shadowBlur: 0,
    shadowColor: "transparent",
  };
  const calls = [];
  const gradient = { addColorStop() {} };
  const methods = {
    createLinearGradient(...args) {
      calls.push(["createLinearGradient", args.length]);
      return gradient;
    },
    createRadialGradient(...args) {
      calls.push(["createRadialGradient", args.length]);
      return gradient;
    },
  };
  return new Proxy(state, {
    get(target, prop) {
      if (prop === "calls") return calls;
      if (prop in target) return target[prop];
      if (prop in methods) return methods[prop];
      return (...args) => {
        calls.push([prop, args.length]);
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
}

test("角色模块导出 3 套皮肤与 6 种动作", () => {
  assert.deepEqual([...SKIN_IDS], ["hero", "barista", "scout"]);
  assert.deepEqual([...CHARACTER_ACTIONS], ["idle", "run", "jump", "fall", "hit", "cheer"]);
  assert.equal(CHARACTER_HEIGHT, 148);
  assert.ok(Object.isFrozen(TRAE_SKINS));
  assert.ok(Object.isFrozen(CHARACTER_ACTIONS));
});

test("三套皮肤共享同一组调色参数键，且配色 / 装备各不相同", () => {
  const skins = SKIN_IDS.map((id) => resolveSkin(id));
  for (const skin of skins) {
    for (const key of SKIN_COLOR_KEYS) {
      assert.equal(typeof skin.colors[key], "string", `${skin.id} 缺少 ${key}`);
      assert.match(skin.colors[key], /^#[0-9a-f]{6}$/i, `${skin.id}.${key} 应为十六进制颜色`);
    }
    assert.ok(Object.isFrozen(skin.colors));
  }
  assert.deepEqual(skins.map((s) => s.gear), ["badge", "coffee", "flag"]);
  assert.deepEqual(skins.map((s) => s.outfit), ["shorts", "cuffed", "pants"]);
  assert.equal(new Set(skins.map((s) => s.colors.housing)).size, 3);
  assert.equal(new Set(skins.map((s) => s.colors.shirt)).size, 3);
  // 主角保留的胸牌与挂绳参数
  assert.equal(skins[0].colors.badgeInk, "#191920");
  // 咖啡师与旗手的专属装备参数
  assert.equal(typeof skins[1].colors.cupSleeve, "string");
  assert.equal(typeof skins[2].colors.flag, "string");
});

test("resolveSkin 支持 id 与自定义对象，未知 id 抛错", () => {
  assert.equal(resolveSkin("hero"), TRAE_SKINS.hero);
  assert.equal(resolveSkin(), TRAE_SKINS.hero);
  const custom = { id: "custom", gear: "badge", outfit: "shorts", colors: { ...TRAE_SKINS.hero.colors } };
  assert.equal(resolveSkin(custom), custom);
  assert.throws(() => resolveSkin("unknown"), /未知的 Trae 皮肤/);
  assert.throws(() => resolveSkin(42), TypeError);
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

test("drawTraeCharacter 可在全部皮肤 × 动作 × 朝向下无异常绘制", () => {
  for (const skin of SKIN_IDS) {
    for (const action of CHARACTER_ACTIONS) {
      for (const facing of [1, -1]) {
        const ctx = createStubContext();
        drawTraeCharacter(ctx, {
          skin,
          action,
          time: 1.23,
          actionTime: action === "hit" ? 0.15 : 0.42,
          facing,
          x: 120,
          y: 260,
          scale: 2,
        });
        assert.ok(ctx.calls.length > 20, `${skin}/${action}/${facing} 应产生绘制调用`);
        assert.ok(ctx.calls.every(([, argc]) => Number.isFinite(argc)));
      }
    }
  }
});

test("角色文字（TRAE 胸牌 / 旗面）在朝向翻转时依然正向绘制", () => {
  for (const skin of ["hero", "scout"]) {
    for (const facing of [1, -1]) {
      const ctx = createStubContext();
      drawTraeCharacter(ctx, { skin, action: "idle", facing, time: 0.5 });
      const textCalls = ctx.calls.filter(([name, argc]) => name === "fillText" && argc >= 3);
      assert.ok(textCalls.length >= 1, `${skin} facing=${facing} 应绘制 TRAE 文字`);
    }
  }
});

test("drawTraeCharacter 参数校验与 TraeCharacter.draw 桥接", () => {
  assert.throws(() => drawTraeCharacter(null, {}), TypeError);
  assert.throws(() => drawTraeCharacter(createStubContext(), { skin: "nope" }), /未知的 Trae 皮肤/);

  const scout = new TraeCharacter({ skin: "scout", action: "run", facing: -1, scale: 1.5 });
  const ctx = createStubContext();
  scout.draw(ctx, 50, 80);
  assert.ok(ctx.calls.some(([name]) => name === "fillText"));
});

test("三套皮肤参数可被一段配置表驱动切换（一套参数换色）", () => {
  const paletteTable = SKIN_IDS.map((id) => {
    const { colors, gear, outfit, name, tagline } = TRAE_SKINS[id];
    return { id, name, tagline, gear, outfit, colorCount: Object.keys(colors).length };
  });
  assert.equal(paletteTable.length, 3);
  for (const row of paletteTable) {
    assert.ok(row.tagline.length > 0);
    assert.ok(row.colorCount >= SKIN_COLOR_KEYS.length);
  }
  // 同一部位在三套皮肤里都能取到颜色，换色无需改绘制逻辑
  for (const key of ["housing", "screen", "eye", "limb", "shoe", "strap"]) {
    const values = SKIN_IDS.map((id) => TRAE_SKINS[id].colors[key]);
    assert.ok(values.every((v) => typeof v === "string"));
  }
});
