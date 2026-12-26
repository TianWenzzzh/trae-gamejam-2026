import test from "node:test";
import assert from "node:assert/strict";
import {
  ARM_LENGTH,
  LONG_ARM_LENGTH,
  clamp,
  jumpVelocity,
  pickTargetHold,
  holdInReach,
  calcScore,
  calcStars,
} from "../src/core.js";
import {
  WORLD_W,
  WORLD_H,
  PLAYER_HALF_W,
  PLAYER_HEIGHT,
  SHOULDER_Y,
  START,
  PLATFORMS,
  HOLDS,
  CHECKPOINTS,
  FINISH,
  MEDALS,
  PACKS,
  ROUTE,
  platformById,
} from "../src/level.js";

const JUMP_HEIGHT = 64;
const GRAVITY = 1600;
const RUN_SPEED = 250;
const JUMP_V = jumpVelocity(JUMP_HEIGHT, GRAVITY);

function xRange(p) {
  return [p.x + PLAYER_HALF_W, p.x + p.w - PLAYER_HALF_W];
}

/** 从来源平台边缘起跳，能否落在目标平台上（Verlet 积分，与实际主循环一致） */
function canJumpTo(a, b) {
  const dir = b.x >= a.x ? 1 : -1;
  const [x0, x1] = xRange(a);
  for (let sx = x0; sx <= x1; sx += 2) {
    let x = sx;
    let y = a.y;
    let vy = -JUMP_V;
    const dt = 1 / 60;
    for (let i = 0; i < 150; i += 1) {
      x += dir * RUN_SPEED * dt;
      const dy = vy * dt + 0.5 * GRAVITY * dt * dt;
      y += dy;
      vy = Math.min(vy + GRAVITY * dt, 1150);
      if (vy > 0 && x + PLAYER_HALF_W > b.x && x - PLAYER_HALF_W < b.x + b.w && y >= b.y && y <= b.y + 40) {
        return true;
      }
      if (y > b.y + 320) break;
    }
  }
  return false;
}

/** 从来源平台站立时，到岩点的最近肩部距离 */
function nearestReach(from, hold) {
  const [x0, x1] = xRange(from);
  let best = Infinity;
  for (let x = x0; x <= x1; x += 1) {
    const d = Math.hypot(hold.x - x, hold.y - (from.y - SHOULDER_Y));
    if (d < best) best = d;
  }
  return best;
}

test("山体 960×2400，检查点高度符合设计：CP0 2300 → CP1 1660 → CP2 1104 → 山顶 500", () => {
  assert.equal(WORLD_W, 960);
  assert.equal(WORLD_H, 2400);
  assert.equal(CHECKPOINTS[0].y, 2300);
  assert.equal(CHECKPOINTS[1].y, 1660);
  assert.equal(CHECKPOINTS[2].y, 1104);
  assert.equal(FINISH.y, 500);
  assert.equal(START.y, 2300);
  assert.equal(platformById("p0").y, 2300);
  assert.equal(platformById("p6").y, 1660);
  assert.equal(platformById("q5").y, 1104);
  assert.equal(platformById("r5").y, 500);
});

test("每段 2–3 处必须抓握的高崖（实际 3 处），且都高于跳高 64px", () => {
  const sections = [
    ["p0", "p1", "p2", "p3", "p4", "p5", "p6"],
    ["p6", "q1", "q2", "q3", "q4", "q5"],
    ["q5", "r1", "r2", "r3", "r4", "r5"],
  ];
  for (const section of sections) {
    const cliffs = HOLDS.filter((h) => section.includes(h.from) && section.includes(h.ledge));
    assert.ok(cliffs.length >= 2 && cliffs.length <= 3, `每段 2–3 处高崖，实际 ${cliffs.length}`);
    for (const hold of cliffs) {
      const from = platformById(hold.from);
      const to = platformById(hold.ledge);
      const rise = from.y - to.y;
      assert.ok(rise > JUMP_HEIGHT, `${hold.id} 高崖高度 ${rise} 必须大于跳高 64`);
    }
  }
});

test("路线每一段要么可跳（台阶 ≤56px、间隙 ≤64px），要么必须抓握（岩点在 180px 臂长内）", () => {
  for (let i = 0; i < ROUTE.length - 1; i += 1) {
    const a = platformById(ROUTE[i]);
    const b = platformById(ROUTE[i + 1]);
    const rise = a.y - b.y;
    assert.ok(rise > 0, `${a.id}→${b.id} 必须向上`);
    const hold = HOLDS.find((h) => h.from === a.id && h.ledge === b.id);
    if (hold) {
      assert.ok(rise > JUMP_HEIGHT, `${a.id}→${b.id} 是必须抓握的高崖`);
      const reach = nearestReach(a, hold);
      assert.ok(reach <= ARM_LENGTH, `${a.id}→${b.id} 岩点 ${hold.id} 最近距离 ${reach.toFixed(1)} 应 ≤ ${ARM_LENGTH}`);
      assert.ok(hold.landing.x >= b.x + PLAYER_HALF_W && hold.landing.x <= b.x + b.w - PLAYER_HALF_W, `${hold.id} 落点必须在目标平台内`);
      assert.ok(hold.landing.y === b.y, `${hold.id} 落点高度必须等于平台顶面`);
    } else {
      assert.ok(rise <= 56, `${a.id}→${b.id} 台阶高度 ${rise} 应 ≤ 56`);
      assert.ok(canJumpTo(a, b), `${a.id}→${b.id} 应可以跳上去`);
    }
  }
});

test("抓握判定：岩点进入 180px 亮圈 + 光标瞄准才能抓（长臂 252 可够更远）", () => {
  const hold = HOLDS[0]; // h1 (634, 2108)
  const from = platformById(hold.from); // p1 (400..520, 2252)
  const shoulder = { x: 506, y: from.y - SHOULDER_Y };
  // 光标瞄准岩点 + 在 180px 内 → 可抓
  assert.equal(pickTargetHold([hold], shoulder, { x: hold.x, y: hold.y }, ARM_LENGTH)?.id, "h1");
  // 光标没瞄准（离岩点超过 42px）→ 抓不到
  assert.equal(pickTargetHold([hold], shoulder, { x: hold.x - 60, y: hold.y }, ARM_LENGTH), null);
  // 站得离岩点太远（>180px）→ 亮圈不亮，抓不到
  const farShoulder = { x: 420, y: from.y - SHOULDER_Y };
  assert.ok(!holdInReach(farShoulder, hold, ARM_LENGTH));
  assert.equal(pickTargetHold([hold], farShoulder, { x: hold.x, y: hold.y }, ARM_LENGTH), null);
  // 长臂 252：更远处也能进圈
  const mid = { x: hold.x - 240, y: hold.y };
  assert.equal(holdInReach(mid, hold, ARM_LENGTH), false);
  assert.equal(holdInReach(mid, hold, LONG_ARM_LENGTH), true);
});

test("平台堆叠：横向重叠的岩台垂直间距 ≥ 160px，避免顶头 / 夹层", () => {
  for (let i = 0; i < PLATFORMS.length; i += 1) {
    for (let j = i + 1; j < PLATFORMS.length; j += 1) {
      const a = PLATFORMS[i];
      const b = PLATFORMS[j];
      const overlapX = a.x < b.x + b.w && a.x + a.w > b.x;
      if (!overlapX) continue;
      assert.ok(Math.abs(a.y - b.y) >= 160, `${a.id} 与 ${b.id} 堆叠过近（Δy=${Math.abs(a.y - b.y)}）`);
    }
  }
  // 玩家高度 46 + 跳高 64 < 最小间距 160 - 台厚 32，站在下层跳不会被上层顶头
  assert.ok(PLAYER_HEIGHT + JUMP_HEIGHT <= 160 - 32);
});

test("勋章 5–9 枚（8 枚）：每枚都能在路线上被靠近或抓握收集", () => {
  assert.ok(MEDALS.length >= 5 && MEDALS.length <= 9);
  assert.equal(MEDALS.length, 8);
  for (const medal of MEDALS) {
    let reachable = false;
    // 站在某个平台上可拾取
    for (const p of PLATFORMS) {
      const [x0, x1] = xRange(p);
      for (let x = x0; x <= x1; x += 2) {
        if (Math.hypot(medal.x - x, medal.y - (p.y - 23)) <= 30) {
          reachable = true;
          break;
        }
      }
      if (reachable) break;
    }
    // 或挂在岩点上可拾取
    if (!reachable) {
      for (const hold of HOLDS) {
        const hx = hold.x + 4;
        const hy = hold.y + 42 - 23;
        if (Math.hypot(medal.x - hx, medal.y - hy) <= 30) {
          reachable = true;
          break;
        }
      }
    }
    // 或登顶时自动收下（终点 140px 内）
    if (!reachable) {
      reachable = Math.hypot(medal.x - FINISH.x, medal.y - FINISH.y) <= 140;
    }
    assert.ok(reachable, `勋章 ${medal.id} 应可被收集`);
  }
});

test("技能包：CP1 二段跳 ×3、CP2 长臂（站稳 0.3s）、第三章 缓降", () => {
  assert.equal(PACKS.length, 3);
  const dj = PACKS.find((p) => p.skill === "doubleJump");
  const la = PACKS.find((p) => p.skill === "longArm");
  const sf = PACKS.find((p) => p.skill === "slowFall");
  assert.ok(dj && la && sf);
  assert.equal(dj.requiresStill, 0);
  assert.equal(la.requiresStill, 0.3);
  assert.equal(sf.requiresStill, 0);
  // 三个技能包都放在对应章节的平台上方可站立拾取
  const djPlat = platformById("p6");
  const laPlat = platformById("q5");
  const sfPlat = platformById("r3");
  assert.ok(Math.abs(dj.y - (djPlat.y - 38)) <= 2);
  assert.ok(Math.abs(la.y - (laPlat.y - 38)) <= 2);
  assert.ok(Math.abs(sf.y - (sfPlat.y - 38)) <= 2);
  assert.ok(dj.x >= djPlat.x && dj.x <= djPlat.x + djPlat.w);
  assert.ok(la.x >= laPlat.x && la.x <= laPlat.x + laPlat.w);
  assert.ok(sf.x >= sfPlat.x && sf.x <= sfPlat.x + sfPlat.w);
});

test("检查点复位：CP1 之后只重置 h4 之后的岩点，CP2 之后只重置 h7 之后的岩点", () => {
  assert.equal(CHECKPOINTS[0].holdIndex, 0);
  assert.equal(CHECKPOINTS[1].holdIndex, 3);
  assert.equal(CHECKPOINTS[2].holdIndex, 6);
  assert.equal(HOLDS.length, 9);
  // CP1 在 p6 上，CP2 在 q5 上
  for (const cp of CHECKPOINTS) {
    const plat = PLATFORMS.find((p) => Math.abs(p.y - cp.y) < 2 && cp.x >= p.x && cp.x <= p.x + p.w);
    assert.ok(plat, `${cp.id} 必须位于某平台顶面`);
    assert.ok(cp.respawn.x >= plat.x + PLAYER_HALF_W && cp.respawn.x <= plat.x + plat.w - PLAYER_HALF_W);
    assert.equal(cp.respawn.y, plat.y);
  }
});

test("计分与星级：勋章×100 + 剩余秒×15 − 滑落×60；1★完成 / 2★≥450 / 3★≥900 且滑落≤2", () => {
  // 典型通关：8 勋章、剩 45 秒、滑落 1 次
  const score = calcScore(8, 45.8, 1);
  assert.equal(score, 800 + 45 * 15 - 60);
  assert.equal(calcStars(score, 1, true), 3);
  // 慢一点：8 勋章、剩 5 秒、滑落 2 次 → 800 + 75 - 120 = 755 → 2★
  const slow = calcScore(8, 5, 2);
  assert.equal(slow, 755);
  assert.equal(calcStars(slow, 2, true), 2);
  // 滑落 3 次即使 900+ 也只有 2★
  assert.equal(calcStars(1000, 3, true), 2);
  // 时间到未登顶 0★
  assert.equal(calcStars(calcScore(6, 0, 2), 2, false), 0);
});
