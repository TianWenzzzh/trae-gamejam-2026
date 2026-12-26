/**
 * trae-character.js — TRAE Friends 角色表现模块（独立、零依赖、Canvas 2D）
 *
 * 设计约定：
 * - 一套方块显示器小人骨架 + 一份调色/装备参数（TRAE_SKINS）驱动三位角色：
 *     hero    蓝衣白裤、TRAE 胸牌与挂绳（主角）
 *     barista 橙背带、手拿咖啡（NPC / 皮肤）
 *     scout   黑红围巾、举 TRAE 绿旗（NPC / 皮肤）
 * - 不包含任何玩法规则；游戏层只需喂入运动状态或主动 play 事件：
 *
 *   import { TraeCharacter } from "./trae-character.js";
 *   const hero = new TraeCharacter({ skin: "hero" });
 *   // 每帧：
 *   hero.setMotion({ vx, vy, grounded }); // 自动在 idle / run / jump / fall 间切换并翻转朝向
 *   hero.update(dt);
 *   hero.draw(ctx, x, y);                   // (x, y) 为脚底中心点
 *   // 反馈事件：
 *   hero.play("hit"); hero.play("cheer");
 *
 * 坐标：角色本地约 84 宽 × 148 高（旗帜最高到 -168），原点在脚底中心，+x 为面朝方向。
 */

export const CHARACTER_ACTIONS = Object.freeze(["idle", "run", "jump", "fall", "hit", "cheer"]);
export const SKIN_IDS = Object.freeze(["hero", "barista", "scout"]);

/** 角色脚底到头顶的逻辑高度（不含举旗） */
export const CHARACTER_HEIGHT = 148;

/** 所有皮肤共享的调色参数键，换色时只需覆盖这一套参数 */
export const SKIN_COLOR_KEYS = Object.freeze([
  "housing",
  "housingLight",
  "housingDark",
  "screen",
  "screenLight",
  "screenEdge",
  "eye",
  "eyeGlow",
  "shirt",
  "shirtLight",
  "shirtDark",
  "sleeve",
  "collar",
  "limb",
  "limbLight",
  "limbDark",
  "bottom",
  "bottomLight",
  "bottomDark",
  "shoe",
  "shoeLight",
  "shoeDark",
  "strap",
  "metal",
  "highlight",
]);

const RUN_VX_THRESHOLD = 24;
const LOCK_SECONDS = Object.freeze({ hit: 0.5, cheer: 1.6 });
const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// 调色 / 装备参数：三位角色共用同一骨架，仅替换 colors 与 outfit / gear
// ---------------------------------------------------------------------------

function createSkin(raw) {
  const colors = { ...raw.colors };
  for (const key of SKIN_COLOR_KEYS) {
    if (typeof colors[key] !== "string") {
      throw new TypeError(`皮肤 ${raw.id} 缺少调色参数 ${key}`);
    }
  }
  return Object.freeze({
    ...raw,
    colors: Object.freeze(colors),
  });
}

export const TRAE_SKINS = Object.freeze({
  hero: createSkin({
    id: "hero",
    name: "阿蓝",
    role: "主角",
    tagline: "蓝衣白裤 · TRAE 胸牌",
    outfit: "shorts",
    gear: "badge",
    accent: "#59b7ff",
    colors: {
      housing: "#b0825c",
      housingLight: "#d7af88",
      housingDark: "#684733",
      screen: "#2b211c",
      screenLight: "#4a382f",
      screenEdge: "#150f0c",
      eye: "#fffaf0",
      eyeGlow: "#ffd36b",
      shirt: "#2f8ee8",
      shirtLight: "#6dbbff",
      shirtDark: "#1a5aa6",
      sleeve: "#2579cc",
      collar: "#f8f3e6",
      limb: "#6d4b37",
      limbLight: "#9b7356",
      limbDark: "#3f2c21",
      bottom: "#f5efe1",
      bottomLight: "#fffdf7",
      bottomDark: "#cfc3ac",
      shoe: "#3a2a21",
      shoeLight: "#5b4334",
      shoeDark: "#201611",
      strap: "#2c2521",
      metal: "#d9dee9",
      highlight: "#ffffff",
      badgeBg: "#fffdf5",
      badgeInk: "#191920",
      badgeBorder: "#b8b3a8",
      badgeAccent: "#3b9af2",
    },
  }),
  barista: createSkin({
    id: "barista",
    name: "小橙",
    role: "咖啡师",
    tagline: "橙背带 · 手拿咖啡",
    outfit: "cuffed",
    gear: "coffee",
    accent: "#ffb347",
    colors: {
      housing: "#eee4d3",
      housingLight: "#fffaf1",
      housingDark: "#b3a38d",
      screen: "#2c221d",
      screenLight: "#4c3a31",
      screenEdge: "#18120f",
      eye: "#fffaf0",
      eyeGlow: "#ffd36b",
      shirt: "#f29a2d",
      shirtLight: "#ffc463",
      shirtDark: "#b86416",
      sleeve: "#e98a21",
      collar: "#fff7e8",
      limb: "#6d4b37",
      limbLight: "#9b7356",
      limbDark: "#3f2c21",
      bottom: "#d7a44a",
      bottomLight: "#f3c977",
      bottomDark: "#9f702b",
      shoe: "#e2c898",
      shoeLight: "#f6e2bd",
      shoeDark: "#ae8f60",
      strap: "#2b2725",
      metal: "#d9dee9",
      highlight: "#ffffff",
      pack: "#2c2725",
      packLight: "#4c443e",
      packDark: "#1a1716",
      cuff: "#fff8ea",
      cup: "#fff7ea",
      cupLight: "#ffffff",
      cupDark: "#dccab0",
      cupSleeve: "#b97438",
      cupSleeveLight: "#dc9a58",
      lid: "#a96832",
      lidLight: "#d18e4e",
      steam: "#fffdf8",
    },
  }),
  scout: createSkin({
    id: "scout",
    name: "墨墨",
    role: "旗手",
    tagline: "黑红围巾 · TRAE 绿旗",
    outfit: "pants",
    gear: "flag",
    accent: "#9be24a",
    colors: {
      housing: "#393436",
      housingLight: "#645b5c",
      housingDark: "#1b181a",
      screen: "#181516",
      screenLight: "#2f2a2c",
      screenEdge: "#0a090a",
      eye: "#fffaf0",
      eyeGlow: "#ffd36b",
      shirt: "#2c2b32",
      shirtLight: "#4d4b56",
      shirtDark: "#151419",
      sleeve: "#232228",
      collar: "#e23a30",
      limb: "#2f2d34",
      limbLight: "#5a5561",
      limbDark: "#18171c",
      bottom: "#232228",
      bottomLight: "#3d3b46",
      bottomDark: "#131217",
      shoe: "#1c1b20",
      shoeLight: "#39363e",
      shoeDark: "#0d0c10",
      strap: "#18171b",
      metal: "#d9dee9",
      highlight: "#ffffff",
      scarf: "#e2382e",
      scarfLight: "#ff6a55",
      scarfDark: "#981a18",
      flag: "#8cdb3e",
      flagLight: "#bdf36b",
      flagDark: "#55a128",
      flagInk: "#1d4a1e",
      pole: "#7b5737",
      poleLight: "#c19564",
      poleDark: "#4d3521",
      soleAccent: "#d4342c",
    },
  }),
});

/** 把皮肤 id 解析为只读皮肤对象；未知 id 直接抛错，便于接入时尽早暴露拼写问题 */
export function resolveSkin(skin = "hero") {
  if (typeof skin === "string") {
    const found = TRAE_SKINS[skin];
    if (!found) throw new Error(`未知的 Trae 皮肤：${skin}`);
    return found;
  }
  if (skin && typeof skin === "object" && skin.colors && skin.gear) return skin;
  throw new TypeError("skin 必须是皮肤 id 或包含 colors / gear 的皮肤对象");
}

/** 把任意输入归一化为合法动作名（未知值回退为 idle） */
export function normalizeAction(action) {
  return CHARACTER_ACTIONS.includes(action) ? action : "idle";
}

/**
 * 纯函数：根据一帧运动状态推断动作。
 * 平台跳跃直接传 vx / vy / grounded；俯视或自定玩法可直接 setAction("run")。
 */
export function resolveAction({ vx = 0, vy = 0, grounded = true } = {}) {
  if (!grounded) return vy > 0 ? "fall" : "jump";
  return Math.abs(vx) > RUN_VX_THRESHOLD ? "run" : "idle";
}

// ---------------------------------------------------------------------------
// 角色控制器：只维护表现状态（动作计时、朝向、锁定），不含物理 / 玩法
// ---------------------------------------------------------------------------

export class TraeCharacter {
  constructor({ skin = "hero", action = "idle", facing = 1, scale = 1 } = {}) {
    this.skin = resolveSkin(skin);
    this.action = normalizeAction(action);
    this.actionTime = 0;
    this.time = 0;
    this.facing = facing < 0 ? -1 : 1;
    this.scale = Number.isFinite(scale) && scale > 0 ? scale : 1;
    this.lockTime = 0;
  }

  /** 切换皮肤（保持当前动作与计时，适合换装 / 换 NPC） */
  setSkin(skin) {
    this.skin = resolveSkin(skin);
    return this;
  }

  /** 直接指定循环动作；会取消 play() 的一次性锁定 */
  setAction(action) {
    const next = normalizeAction(action);
    if (next !== this.action) {
      this.action = next;
      this.actionTime = 0;
    }
    this.lockTime = 0;
    return this;
  }

  /** 播放一次性反馈动作（hit / cheer），结束后回到 idle，等待下一次运动状态 */
  play(action, seconds) {
    const next = normalizeAction(action);
    if (next === "idle") return this.setAction("idle");
    this.action = next;
    this.actionTime = 0;
    const fallback = LOCK_SECONDS[next] ?? 0;
    this.lockTime = Math.max(0, Number.isFinite(seconds) ? seconds : fallback);
    return this;
  }

  /**
   * 由运动状态驱动动作与朝向；一次性动作播放期间不被打断。
   * @param {{ vx?: number, vy?: number, grounded?: boolean }} motion
   */
  setMotion({ vx = 0, vy = 0, grounded = true } = {}) {
    if (Math.abs(vx) > RUN_VX_THRESHOLD * 0.5) {
      this.facing = vx < 0 ? -1 : 1;
    }
    if (this.lockTime > 0) return this.action;
    return this.setAction(resolveAction({ vx, vy, grounded })).action;
  }

  /** 推进表现计时（dt 上限 0.1s，切后台回来不会跳帧） */
  update(dt = 0) {
    const step = Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.1));
    this.time += step;
    this.actionTime += step;
    if (this.lockTime > 0) {
      this.lockTime -= step;
      // 留一点浮点余量：0.5 秒分 5 次 0.1 秒扣完也能在最后一帧准时回到 idle
      if (this.lockTime <= 1e-6) {
        this.lockTime = 0;
        this.action = "idle";
        this.actionTime = 0;
      }
    }
    return this;
  }

  get locked() {
    return this.lockTime > 0;
  }

  draw(ctx, x = 0, y = 0, options = {}) {
    drawTraeCharacter(ctx, {
      ...options,
      skin: this.skin,
      action: this.action,
      time: this.time,
      actionTime: this.actionTime,
      facing: options.facing ?? this.facing,
      scale: options.scale ?? this.scale,
      x,
      y,
    });
    return this;
  }
}

// ---------------------------------------------------------------------------
// 几何与绘制小工具
// ---------------------------------------------------------------------------

function num(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function linear(ctx, x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [offset, color] of stops) g.addColorStop(offset, color);
  return g;
}

function roundedPath(ctx, x, y, w, h, r) {
  const rr = Math.min(Math.max(0, r), Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fillR(ctx, x, y, w, h, r, fill) {
  roundedPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function strokeR(ctx, x, y, w, h, r, stroke, lineWidth = 1) {
  roundedPath(ctx, x, y, w, h, r);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function circle(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** 四角闪光星（用于欢呼粒子、眼睛高光） */
function drawSpark(ctx, x, y, r, color, alpha = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const radius = i % 2 === 0 ? r : r * 0.28;
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** 竖向菱形闪光眼（带微微内凹的星芒边，可爱且有辨识度） */
function diamondPath(ctx, w, h, pinch = 0.3) {
  ctx.beginPath();
  ctx.moveTo(0, -h);
  ctx.quadraticCurveTo(w * pinch, -h * pinch, w, 0);
  ctx.quadraticCurveTo(w * pinch, h * pinch, 0, h);
  ctx.quadraticCurveTo(-w * pinch, h * pinch, -w, 0);
  ctx.quadraticCurveTo(-w * pinch, -h * pinch, 0, -h);
  ctx.closePath();
}

/**
 * 局部坐标处于镜像（facing = -1）时仍把文字画正：
 * 外层已应用 scale(facing, 1)，这里再抵消一次，并用 facing 修正旋转方向。
 */
function drawTextUpright(ctx, text, x, y, facing, font, fill, rotation = 0, align = "center") {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing, 1);
  ctx.rotate(rotation);
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = fill;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 动作姿态
// ---------------------------------------------------------------------------

function buildPose(skin, action, time, t) {
  const pose = {
    bodyY: 0,
    bodyX: 0,
    tilt: 0,
    headTilt: 0,
    headX: 0,
    headY: 0,
    eyes: "diamond",
    blink: 1,
    legBack: { angle: 0, lift: 0 },
    legFront: { angle: 0, lift: 0 },
    armBack: { out: 0.14, elbowIn: 0.08 },
    armFront: { out: 0.14, elbowIn: 0.08 },
    scarfLift: 0,
    shadowScale: 1,
    dust: 0,
    airTrail: 0,
    hit: 0,
    cheerSparkle: 0,
  };

  if (action === "idle") {
    const breath = Math.sin(time * 2.3);
    pose.bodyY = breath * 0.9 + 0.6;
    pose.headTilt = Math.sin(time * 1.15) * 0.018;
    pose.headY = Math.sin(time * 2.3 + 0.5) * 0.7;
    pose.armBack.out = 0.14 + breath * 0.02;
    pose.armFront.out = 0.14 + breath * 0.02;
    pose.armBack.elbowIn = 0.09;
    pose.armFront.elbowIn = 0.09;
    pose.shadowScale = 1 + breath * 0.012;
    // 约每 3.8 秒眨一次眼：快速闭合再睁开
    const cycle = time % 3.8;
    if (cycle > 3.52) {
      const p = (cycle - 3.52) / 0.28;
      pose.blink = Math.max(0.1, 1 - Math.sin(p * Math.PI));
    }
  } else if (action === "run") {
    const s = Math.sin(time * 14.5);
    const c = Math.cos(time * 14.5);
    // 跨步越大，双腿绕髋旋转带来的高度损失越多；下沉重心让支撑脚贴住地面
    const stride = 0.62 * Math.abs(s);
    pose.bodyY = 0.5 + 35 * (1 - Math.cos(stride));
    pose.tilt = 0.075;
    pose.headTilt = -0.045 + Math.sin(time * 29) * 0.018;
    pose.headY = Math.abs(c) * 1.1;
    // 前腿向面朝方向迈出（负角），后腿向后蹬（正角）
    pose.legFront.angle = -s * 0.62;
    pose.legFront.lift = Math.max(0, s) * 4.2;
    pose.legBack.angle = s * 0.62;
    pose.legBack.lift = Math.max(0, -s) * 4.2;
    // 对侧摆臂：前腿迈出时，后臂屈肘摆到身前，前臂向侧后方打开
    pose.armFront.out = 0.34 + s * 0.3;
    pose.armFront.elbowIn = 0.95 - s * 0.25;
    pose.armBack.out = 0.34 - s * 0.3;
    pose.armBack.elbowIn = 0.95 + s * 0.25;
    pose.dust = 1;
    pose.shadowScale = 0.96 + 0.03 * Math.abs(c);
    pose.scarfLift = 0.65;
  } else if (action === "jump") {
    const rise = clamp(t / 0.18, 0, 1);
    pose.bodyY = -1.2 - (1 - rise) * 2.4;
    pose.tilt = -0.03;
    pose.headTilt = -0.045;
    pose.headY = 1.4;
    pose.legFront.angle = -0.38;
    pose.legBack.angle = 0.42;
    pose.legFront.lift = 3.4;
    pose.legBack.lift = 1.2;
    pose.armFront.out = 2.05 + Math.sin(time * 6) * 0.08;
    pose.armFront.elbowIn = -0.18;
    pose.armBack.out = 1.75 + Math.cos(time * 6) * 0.08;
    pose.armBack.elbowIn = -0.12;
    pose.scarfLift = 1.1;
    pose.airTrail = 0.85;
    pose.shadowScale = 0.72;
  } else if (action === "fall") {
    const flutter = Math.sin(time * 12) * 0.05;
    pose.bodyY = Math.sin(time * 16) * 0.6;
    pose.tilt = -0.06;
    pose.headTilt = 0.025;
    pose.blink = 0.92;
    pose.legFront.angle = -0.28 + flutter;
    pose.legBack.angle = 0.34 - flutter;
    pose.legFront.lift = 1.2;
    pose.legBack.lift = 0.6;
    pose.armFront.out = 1.95;
    pose.armFront.elbowIn = 0.12;
    pose.armBack.out = 1.95;
    pose.armBack.elbowIn = 0.12;
    pose.scarfLift = 1.35;
    pose.airTrail = 1;
    pose.shadowScale = 0.55;
  } else if (action === "hit") {
    const k = 1 - clamp(t / 0.5, 0, 1);
    pose.bodyX = Math.sin(t * 72) * 4.2 * k;
    pose.tilt = -0.04 + Math.sin(t * 40) * 0.1 * k;
    pose.headTilt = 0.1 * k;
    pose.headY = 1 + 1.6 * k;
    pose.eyes = "hurt";
    pose.armFront.out = 1.15;
    pose.armFront.elbowIn = 0.42;
    pose.armBack.out = 1.05;
    pose.armBack.elbowIn = 0.42;
    pose.legFront.angle = 0.14;
    pose.legBack.angle = -0.12;
    pose.scarfLift = 0.8;
    pose.shadowScale = 0.94;
    pose.hit = k;
  } else if (action === "cheer") {
    const phase = t * 9.5;
    const bounce = Math.abs(Math.sin(phase));
    pose.bodyY = -bounce * 8;
    pose.tilt = Math.sin(phase * 0.5) * 0.03;
    pose.headTilt = Math.sin(phase) * 0.035;
    pose.eyes = "happy";
    pose.armFront.out = 2.15 + Math.sin(phase) * 0.1;
    pose.armFront.elbowIn = -0.22;
    pose.armBack.out = 2.15 + Math.cos(phase) * 0.1;
    pose.armBack.elbowIn = -0.22;
    pose.legFront.angle = bounce > 0.55 ? -0.14 : 0;
    pose.legBack.angle = bounce > 0.55 ? 0.14 : 0;
    pose.scarfLift = 0.9;
    pose.cheerSparkle = 1;
    pose.shadowScale = 0.88 + bounce * 0.08;
  }

  applyGearPose(skin, action, pose, time, t);
  return pose;
}

/** 有手持装备时的前臂姿态覆盖：保证咖啡不洒、旗杆一直举稳 */
function applyGearPose(skin, action, pose, time, t) {
  if (skin.gear === "coffee") {
    const sway = Math.sin(time * 2.2) * 0.04;
    if (action === "cheer") {
      pose.armFront = { out: 2.25 + Math.sin(t * 9.5) * 0.08, elbowIn: -0.16 };
    } else if (action === "hit") {
      pose.armFront = { out: 0.75, elbowIn: 0.95 };
    } else if (action === "run") {
      pose.armFront = { out: 0.5 + Math.sin(time * 14.5) * 0.05, elbowIn: 1.28 };
    } else if (action === "jump") {
      pose.armFront = { out: 0.85, elbowIn: 1.0 };
    } else if (action === "fall") {
      pose.armFront = { out: 1.35, elbowIn: 0.55 };
    } else {
      pose.armFront = { out: 0.42 + sway, elbowIn: 1.3 - sway * 0.4 };
    }
  } else if (skin.gear === "flag") {
    let out = 1.15 + Math.sin(time * 2.3) * 0.018;
    let elbowIn = -1.42;
    if (action === "cheer") {
      out = 1.38 + Math.sin(t * 9.5) * 0.07;
      elbowIn = -1.48;
    } else if (action === "hit") {
      out = 0.78;
      elbowIn = -0.65;
    } else if (action === "jump") {
      out = 1.32;
      elbowIn = -1.4;
    } else if (action === "fall") {
      out = 1.22;
      elbowIn = -1.25;
    } else if (action === "run") {
      out = 1.2 + Math.sin(time * 29) * 0.03;
      elbowIn = -1.36;
    }
    pose.armFront = { out, elbowIn };
  }
}

/** 由手臂角度推算手心坐标（与 drawArm 使用同一套变换） */
function armHandPosition(side, arm) {
  const a1 = -side * arm.out;
  const a2 = a1 + side * arm.elbowIn;
  const shoulderX = side * 26.5;
  const shoulderY = -83;
  const elbowX = shoulderX - Math.sin(a1) * 18;
  const elbowY = shoulderY + Math.cos(a1) * 18;
  return {
    x: elbowX - Math.sin(a2) * 20.5,
    y: elbowY + Math.cos(a2) * 20.5,
    angle: a2,
  };
}

// ---------------------------------------------------------------------------
// 角色部件
// ---------------------------------------------------------------------------

function drawGroundShadow(ctx, scale, shadowScale, shadowAlpha) {
  const rx = 39 * scale * shadowScale;
  const ry = 8.5 * scale * shadowScale;
  ctx.save();
  ctx.translate(0, 3 * scale);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, rx * 0.22, 0, 0, rx);
  g.addColorStop(0, `rgba(18, 32, 58, ${0.34 * shadowAlpha})`);
  g.addColorStop(0.64, `rgba(18, 32, 58, ${0.15 * shadowAlpha})`);
  g.addColorStop(1, "rgba(18, 32, 58, 0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawBackFx(ctx, skin, pose, time, t) {
  const c = skin.colors;

  if (pose.dust) {
    const base = (t * 2.6) % 1;
    for (let i = 0; i < 3; i += 1) {
      const q = (base + i / 3) % 1;
      const px = -31 - q * 27;
      const py = -4 - q * 8 - i * 2;
      const r = 3.6 + q * 7;
      ctx.save();
      ctx.globalAlpha = (1 - q) * 0.5;
      circle(ctx, px, py, r, "#fff8ec");
      ctx.restore();
    }
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.42)";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    for (let i = 0; i < 2; i += 1) {
      const q = (t * 3.1 + i * 0.5) % 1;
      const x = -43 - i * 8 - q * 8;
      const y = -58 + i * 17;
      ctx.globalAlpha = (1 - q) * 0.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 9, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (pose.airTrail) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.8;
    const falling = pose.scarfLift > 1.2;
    for (let i = 0; i < 3; i += 1) {
      const q = (t * 2.4 + i / 3) % 1;
      ctx.globalAlpha = (1 - q) * 0.5 * pose.airTrail;
      const x = -38 - i * 8;
      const y = falling ? -132 + q * 22 : 8 - q * 24;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y - 12);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (pose.hit > 0) {
    const k = pose.hit;
    ctx.save();
    ctx.translate(0, -108);
    ctx.lineCap = "round";
    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * TAU + 0.26 + (1 - k) * 0.7;
      const inner = 50 + (1 - k) * 18;
      const outer = inner + 11 + k * 15;
      ctx.globalAlpha = 0.9 * k;
      ctx.strokeStyle = i % 3 === 0 ? "#ffd166" : i % 3 === 1 ? "#ff6b5a" : c.eye;
      ctx.lineWidth = i % 3 === 0 ? 4.2 : 3.4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.35 * k;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 46 + (1 - k) * 20, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
}

function drawFrontFx(ctx, skin, pose, time) {
  if (!pose.cheerSparkle) return;
  const c = skin.colors;
  const points = [
    [-64, -128, 5.6],
    [-49, -160, 3.8],
    [58, -150, 5.2],
    [72, -112, 4],
    [-57, -78, 4.4],
    [64, -72, 3.4],
  ];
  for (let i = 0; i < points.length; i += 1) {
    const [px, py, size] = points[i];
    const pulse = 0.62 + 0.38 * Math.sin(time * 7.5 + i * 1.7);
    const dx = Math.sin(time * 4 + i * 2.1) * 2.6;
    drawSpark(ctx, px + dx, py + Math.cos(time * 4.6 + i) * 2.4, size * pulse, i % 2 === 0 ? "#fff6cf" : c.eyeGlow, 0.9);
    drawSpark(ctx, px + dx, py + Math.cos(time * 4.6 + i) * 2.4, size * pulse * 0.45, "#ffffff", 0.95);
  }
}

function drawScarfTail(ctx, skin, pose, time) {
  if (skin.gear !== "flag") return;
  const c = skin.colors;
  const lift = pose.scarfLift;
  const ax = -18;
  const ay = -88;
  const len = 34 + lift * 8;
  const endX = ax - len * (0.72 + 0.22 * lift);
  const endY = ay + len * (0.72 - 0.95 * lift);
  const midX = ax - len * (0.38 + 0.1 * lift);
  const midY = ay + len * (0.1 - 0.42 * lift);
  const wob = Math.sin(time * 6.5) * (1.8 + lift * 2.6);
  const wob2 = Math.cos(time * 5.4 + 0.7) * (1.2 + lift * 1.8);

  ctx.beginPath();
  ctx.moveTo(ax + 4, ay - 6);
  ctx.bezierCurveTo(midX, midY - 6 + wob * 0.4, endX + 8, endY - 5 + wob, endX, endY - 1 + wob2);
  ctx.lineTo(endX + 1, endY + 7 + wob2);
  ctx.bezierCurveTo(endX + 10, endY + 9 + wob, midX, midY + 8 + wob * 0.5, ax + 2, ay + 6);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, ax, ay, endX, endY + 8, [
    [0, c.scarfLight],
    [0.45, c.scarf],
    [1, c.scarfDark],
  ]);
  ctx.fill();
  ctx.strokeStyle = "rgba(60,8,8,0.28)";
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(ax - 2, ay - 3);
  ctx.quadraticCurveTo(midX, midY - 1 + wob * 0.4, endX + 9, endY + 1 + wob2);
  ctx.stroke();
}

function drawLeg(ctx, side, leg, skin) {
  const c = skin.colors;
  const outfit = skin.outfit;
  ctx.save();
  ctx.translate(side * 13.5, -36 - leg.lift);
  ctx.rotate(leg.angle);
  ctx.translate(0, 1);

  const fabric =
    outfit === "shorts"
      ? linear(ctx, 0, -6, 0, 34, [
          [0, c.limbLight],
          [0.42, c.limb],
          [1, c.limbDark],
        ])
      : linear(ctx, 0, -6, 0, 34, [
          [0, c.bottomLight],
          [0.42, c.bottom],
          [1, c.bottomDark],
        ]);
  fillR(ctx, -9.4, -8, 18.8, 35, 4.6, fabric);

  // 腿侧柔和高光
  ctx.save();
  roundedPath(ctx, -9.4, -8, 18.8, 35, 4.6);
  ctx.clip();
  ctx.fillStyle = "rgba(255,255,255,0.1)";
  ctx.fillRect(-8, -6, 3.8, 26);
  ctx.restore();

  if (outfit === "cuffed") {
    fillR(ctx, -10.2, 17, 20.4, 8.6, 3, c.cuff);
    ctx.strokeStyle = "rgba(96,72,36,0.18)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-9, 21.4);
    ctx.lineTo(9, 21.4);
    ctx.stroke();
    fillR(ctx, -10.2, 24, 20.4, 11, 4, linear(ctx, 0, 23, 0, 35, [
      [0, c.shoeLight],
      [0.45, c.shoe],
      [1, c.shoeDark],
    ]));
  } else if (outfit === "shorts") {
    fillR(ctx, -10.2, 22, 20.4, 13, 4.2, linear(ctx, 0, 21, 0, 35, [
      [0, c.shoeLight],
      [0.42, c.shoe],
      [1, c.shoeDark],
    ]));
    fillR(ctx, -10.2, 31.6, 20.4, 3.4, 1.7, c.shoeDark);
  } else {
    fillR(ctx, -10.2, 22, 20.4, 13, 4.2, linear(ctx, 0, 21, 0, 35, [
      [0, c.shoeLight],
      [0.42, c.shoe],
      [1, c.shoeDark],
    ]));
    fillR(ctx, -10.2, 32.2, 20.4, 2.8, 1.4, c.soleAccent ?? c.scarfDark);
  }

  // 鞋面高光小弧
  ctx.strokeStyle = "rgba(255,255,255,0.2)";
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-6.4, 26);
  ctx.lineTo(-2.2, 26);
  ctx.stroke();
  ctx.restore();
}

function drawHips(ctx, skin) {
  const c = skin.colors;
  if (skin.outfit === "shorts") {
    const g = linear(ctx, 0, -60, 0, -27, [
      [0, c.bottomLight],
      [0.5, c.bottom],
      [1, c.bottomDark],
    ]);
    fillR(ctx, -26, -60, 52, 23, 8, g);
    fillR(ctx, -26, -47, 24.6, 20, 6, g);
    fillR(ctx, 1.4, -47, 24.6, 20, 6, g);
    // 裤管中缝与下摆投影
    ctx.strokeStyle = "rgba(86,68,48,0.25)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -45);
    ctx.lineTo(0, -29.5);
    ctx.stroke();
    ctx.fillStyle = "rgba(70,52,34,0.13)";
    fillR(ctx, -26, -32, 51.5, 4, 2, "rgba(70,52,34,0.13)");
  } else {
    const g = linear(ctx, 0, -58, 0, -32, [
      [0, c.bottomLight],
      [0.5, c.bottom],
      [1, c.bottomDark],
    ]);
    fillR(ctx, -26, -58, 52, 26, 7, g);
    ctx.save();
    roundedPath(ctx, -26, -58, 52, 26, 7);
    ctx.clip();
    ctx.fillStyle = "rgba(0,0,0,0.14)";
    ctx.fillRect(-26, -38, 52, 6);
    ctx.restore();
  }
}

function drawTorso(ctx, skin) {
  const c = skin.colors;
  const g = linear(ctx, 0, -90, 0, -46, [
    [0, c.shirtLight],
    [0.42, c.shirt],
    [1, c.shirtDark],
  ]);
  fillR(ctx, -25.5, -89, 51, 42, 8, g);

  // 下摆阴影与侧边高光
  ctx.save();
  roundedPath(ctx, -25.5, -89, 51, 42, 8);
  ctx.clip();
  ctx.fillStyle = linear(ctx, 0, -55, 0, -47, [
    [0, "rgba(0,0,0,0)"],
    [1, "rgba(0,0,0,0.2)"],
  ]);
  ctx.fillRect(-26, -56, 52, 10);
  ctx.fillStyle = "rgba(255,255,255,0.15)";
  ctx.beginPath();
  ctx.moveTo(-25.5, -86);
  ctx.quadraticCurveTo(-17, -84, -19, -53);
  ctx.lineTo(-25.5, -50);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 领口打底衫
  fillR(ctx, -12.5, -91.5, 25, 9, 4.5, c.collar);
  if (skin.gear !== "flag") {
    ctx.fillStyle = c.collar;
    ctx.beginPath();
    ctx.moveTo(-9.5, -88.5);
    ctx.lineTo(0, -79.5);
    ctx.lineTo(9.5, -88.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(20,35,60,0.12)";
    ctx.lineWidth = 1.1;
    ctx.stroke();
  } else {
    // 深色上衣的简洁拉链线
    ctx.strokeStyle = "rgba(255,255,255,0.13)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -84);
    ctx.lineTo(0, -48);
    ctx.stroke();
  }
}

function drawTorsoFront(ctx, skin, facing) {
  const c = skin.colors;

  if (skin.gear === "badge") {
    // 斜挎包带
    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = c.strap;
    ctx.lineWidth = 6.4;
    ctx.beginPath();
    ctx.moveTo(-21, -87);
    ctx.lineTo(23.5, -51);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.15)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-20, -84.4);
    ctx.lineTo(22.4, -49.6);
    ctx.stroke();
    // 包带扣
    ctx.translate(13, -60.5);
    ctx.rotate(Math.atan2(36, 44.5));
    fillR(ctx, -4.6, -3.4, 9.2, 6.8, 2.2, c.metal);
    fillR(ctx, -2.6, -1.6, 5.2, 3.2, 1.2, c.strap);
    ctx.restore();

    // 胸牌挂绳
    ctx.save();
    ctx.strokeStyle = c.metal;
    ctx.lineWidth = 1.7;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-10, -87.5);
    ctx.lineTo(7, -75.2);
    ctx.lineTo(10.5, -87.5);
    ctx.stroke();
    circle(ctx, 7, -74.6, 2.1, c.metal);

    // TRAE 胸牌
    ctx.translate(7, -65.5);
    ctx.rotate(-0.035);
    fillR(ctx, -11.4, -7.5, 24, 17, 3.4, "rgba(12,20,40,0.22)");
    fillR(ctx, -12, -8.6, 24, 17, 3.4, c.badgeBorder);
    fillR(ctx, -10.6, -7.2, 21.2, 14.2, 2.3, c.badgeBg);
    fillR(ctx, -8.6, -5.8, 17.2, 2, 1, c.badgeAccent);
    fillR(ctx, -3.1, -8.2, 6.2, 2.2, 1.1, "#6e685f");
    drawTextUpright(ctx, "TRAE", 0, 2.1, facing, '900 7.2px "Arial Black", "Arial", sans-serif', c.badgeInk, 0, "center");
    ctx.restore();
  } else if (skin.gear === "coffee") {
    // 背带裤双肩带与卡扣
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.strokeStyle = c.pack;
      ctx.lineWidth = 6.6;
      ctx.beginPath();
      ctx.moveTo(side * 17, -87);
      ctx.lineTo(side * 14.6, -49);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.14)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(side * 18.4, -85);
      ctx.lineTo(side * 16.2, -51);
      ctx.stroke();
      // 卡扣
      ctx.translate(side * 15.7, -63.5);
      fillR(ctx, -5, -3.6, 10, 7.2, 2.4, c.packLight);
      fillR(ctx, -3, -1.6, 6, 3.2, 1.2, c.packDark);
      ctx.restore();
    }
  }
}

function drawNeck(ctx, skin) {
  const c = skin.colors;
  ctx.fillStyle = c.limbDark;
  fillR(ctx, -8.5, -94, 17, 10, 3.5, c.limbDark);
}

function drawHead(ctx, skin, pose, time, facing) {
  const c = skin.colors;
  ctx.save();
  ctx.translate(0, -86);
  ctx.rotate(pose.headTilt);
  ctx.translate(pose.headX, pose.headY - 30);

  // 显示器机壳
  fillR(ctx, -42, -31, 84, 61, 12.5, linear(ctx, 0, -31, 0, 30, [
    [0, c.housingLight],
    [0.36, c.housing],
    [1, c.housingDark],
  ]));
  // 机壳顶部柔和高光 + 底部压边
  ctx.save();
  roundedPath(ctx, -42, -31, 84, 61, 12.5);
  ctx.clip();
  ctx.fillStyle = "rgba(255,255,255,0.2)";
  fillR(ctx, -34, -29.2, 68, 3.4, 1.7, "rgba(255,255,255,0.2)");
  ctx.fillStyle = "rgba(0,0,0,0.16)";
  ctx.fillRect(-42, 26, 84, 5);
  ctx.restore();

  // 屏幕外框与屏面
  fillR(ctx, -30, -23, 60, 43, 9, c.screenEdge);
  fillR(ctx, -28, -21, 56, 39, 7, linear(ctx, 0, -21, 0, 18, [
    [0, c.screenLight],
    [0.34, c.screen],
    [1, c.screenEdge],
  ]));

  // 屏幕玻璃高光（左上斜切）
  ctx.save();
  roundedPath(ctx, -28, -21, 56, 39, 7);
  ctx.clip();
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.beginPath();
  ctx.moveTo(-28, -21);
  ctx.lineTo(-4, -21);
  ctx.lineTo(-22, 4);
  ctx.lineTo(-28, 4);
  ctx.closePath();
  ctx.fill();
  // 眼睛后方的暖光
  const glow = ctx.createRadialGradient(0, -1, 2, 0, -1, 27);
  glow.addColorStop(0, "rgba(255,214,130,0.24)");
  glow.addColorStop(0.6, "rgba(255,190,90,0.08)");
  glow.addColorStop(1, "rgba(255,190,90,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(-28, -21, 56, 39);
  ctx.restore();

  // 屏幕内沿描边
  strokeR(ctx, -28, -21, 56, 39, 7, "rgba(255,255,255,0.09)", 1.1);

  drawEyes(ctx, skin, pose, time);

  // 显示器下巴的小凹槽（保留一点机壳层次，不抢戏）
  fillR(ctx, -8, 27.2, 16, 2.2, 1.1, "rgba(0,0,0,0.2)");
  ctx.restore();
}

function drawEyes(ctx, skin, pose, time) {
  const c = skin.colors;
  const eyeY = -1.4;
  const closed = pose.blink <= 0.24;

  for (const side of [-1, 1]) {
    const ex = side * 14;
    ctx.save();
    ctx.translate(ex, eyeY);

    if (pose.eyes === "happy") {
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(255,211,107,0.3)";
      ctx.lineWidth = 8.4;
      ctx.beginPath();
      ctx.moveTo(-7.2, 2.8);
      ctx.quadraticCurveTo(0, -7.2, 7.2, 2.8);
      ctx.stroke();
      ctx.strokeStyle = c.eye;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-7.2, 2.8);
      ctx.quadraticCurveTo(0, -7.2, 7.2, 2.8);
      ctx.stroke();
    } else if (pose.eyes === "hurt") {
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(255,107,90,0.34)";
      ctx.lineWidth = 7.6;
      ctx.beginPath();
      ctx.moveTo(-6.2, -6.4);
      ctx.lineTo(6.2, 6.4);
      ctx.moveTo(6.2, -6.4);
      ctx.lineTo(-6.2, 6.4);
      ctx.stroke();
      ctx.strokeStyle = c.eye;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(-6.2, -6.4);
      ctx.lineTo(6.2, 6.4);
      ctx.moveTo(6.2, -6.4);
      ctx.lineTo(-6.2, 6.4);
      ctx.stroke();
    } else if (closed) {
      ctx.lineCap = "round";
      ctx.strokeStyle = c.eye;
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.moveTo(-7.4, 0.4);
      ctx.quadraticCurveTo(0, 2.4, 7.4, 0.4);
      ctx.stroke();
    } else {
      const twinkle = 1 + 0.06 * Math.sin(time * 5 + side * 1.3);
      const w = 7.6 * twinkle;
      const h = 10.4 * twinkle * pose.blink;
      // 三层柔光替代阴影，缩放时依旧干净
      const halos = [
        [1.62, 0.13],
        [1.32, 0.2],
        [1.12, 0.34],
      ];
      for (const [k, alpha] of halos) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = c.eyeGlow;
        diamondPath(ctx, w * k, h * k);
        ctx.fill();
        ctx.restore();
      }
      ctx.save();
      ctx.fillStyle = c.eye;
      diamondPath(ctx, w, h);
      ctx.fill();
      ctx.restore();

      // 眼角小星芒
      const spark = 0.55 + 0.45 * Math.sin(time * 7 + side * 2.2);
      drawSpark(ctx, side * 22.2, -12.5, 2.2 + spark * 1.2, c.eye, 0.85);
    }
    ctx.restore();
  }
}

function drawArm(ctx, side, arm, skin) {
  const c = skin.colors;
  const a1 = -side * arm.out;
  const elbow = side * arm.elbowIn;

  ctx.save();
  ctx.translate(side * 26.5, -83);
  ctx.rotate(a1);

  // 短袖袖口
  fillR(ctx, -7.9, -4.8, 15.8, 17, 5.4, linear(ctx, 0, -4, 0, 12, [
    [0, c.shirtLight],
    [0.52, c.sleeve],
    [1, c.shirtDark],
  ]));
  // 上臂
  fillR(ctx, -5.6, 8.5, 11.2, 12.5, 4, linear(ctx, 0, 8, 0, 21, [
    [0, c.limbLight],
    [0.5, c.limb],
    [1, c.limbDark],
  ]));

  ctx.translate(0, 18);
  ctx.rotate(elbow);

  // 前臂
  fillR(ctx, -5.5, -1.2, 11, 19.5, 4, linear(ctx, 0, -1, 0, 18, [
    [0, c.limbLight],
    [0.5, c.limb],
    [1, c.limbDark],
  ]));
  if (skin.outfit === "cuffed") {
    fillR(ctx, -6.2, 11.6, 12.4, 6.6, 2.8, c.cuff);
    ctx.fillStyle = "rgba(90,64,32,0.18)";
    ctx.fillRect(-5.4, 16.6, 10.8, 1.3);
  }
  // 手（方块小手）
  fillR(ctx, -6, 15.4, 12, 9.8, 3.6, linear(ctx, 0, 15, 0, 25, [
    [0, c.limbLight],
    [0.55, c.limb],
    [1, c.limbDark],
  ]));
  ctx.restore();
}

function drawScarfWrap(ctx, skin, time) {
  if (skin.gear !== "flag") return;
  const c = skin.colors;
  ctx.save();
  ctx.translate(0, -85);
  ctx.rotate(-0.035 + Math.sin(time * 2.6) * 0.012);
  const g = linear(ctx, 0, -8, 0, 8, [
    [0, c.scarfLight],
    [0.5, c.scarf],
    [1, c.scarfDark],
  ]);
  fillR(ctx, -26.5, -7.5, 53, 15.5, 6.5, g);
  // 布料折痕与高光
  ctx.strokeStyle = "rgba(70,8,8,0.22)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-10, -6.5);
  ctx.quadraticCurveTo(-6, 0, -9, 7);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(12, -6.5);
  ctx.quadraticCurveTo(8, 0, 11, 7);
  ctx.stroke();
  fillR(ctx, -17, -5.4, 25, 2.6, 1.3, "rgba(255,255,255,0.22)");
  // 侧边围巾结
  fillR(ctx, -28, -8.6, 13.5, 17.5, 5, linear(ctx, -28, 0, -14, 0, [
    [0, c.scarfDark],
    [0.5, c.scarf],
    [1, c.scarfLight],
  ]));
  ctx.restore();
}

function drawFlag(ctx, skin, pose, time, hand, facing) {
  const c = skin.colors;
  const px = hand.x + 0.4;
  const handY = hand.y;
  const topY = -164;

  // 旗杆
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = linear(ctx, px - 2, 0, px + 4, 0, [
    [0, c.poleDark],
    [0.5, c.pole],
    [1, c.poleLight],
  ]);
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(px - 1.5, handY + 15);
  ctx.lineTo(px + 2.5, topY + 3);
  ctx.stroke();
  // 杆顶金色小球
  circle(ctx, px + 2.6, topY + 1.6, 3.1, "#ffd166");
  circle(ctx, px + 2, topY + 0.9, 1.2, "#fff7d6");
  ctx.restore();

  // 飘动的 TRAE 绿旗
  const amp = 2.2 + pose.scarfLift * 2.3;
  const sway = Math.sin(time * 5.4) * amp;
  const sway2 = Math.sin(time * 5.4 + 1.1) * amp * 0.6;
  const x0 = px + 2;
  const y0 = topY + 4;
  const w = 42;
  const h = 27;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.bezierCurveTo(x0 + w * 0.3, y0 - 3 + sway * 0.35, x0 + w * 0.72, y0 - 4 + sway * 0.7, x0 + w, y0 - 1 + sway);
  ctx.lineTo(x0 + w * 0.94, y0 + h - 1 + sway * 0.85);
  ctx.bezierCurveTo(x0 + w * 0.68, y0 + h - 3 + sway * 0.55, x0 + w * 0.3, y0 + h - 1 + sway * 0.2, x0, y0 + h);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, x0, y0, x0 + w, y0 + h, [
    [0, c.flagLight],
    [0.48, c.flag],
    [1, c.flagDark],
  ]);
  ctx.fill();
  ctx.strokeStyle = "rgba(24,72,24,0.35)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // 旗面褶皱高光
  ctx.strokeStyle = "rgba(255,255,255,0.3)";
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x0 + 5, y0 + 4);
  ctx.quadraticCurveTo(x0 + 15, y0 + 4 + sway2 * 0.4, x0 + 26, y0 + 5 + sway * 0.2);
  ctx.stroke();

  drawTextUpright(
    ctx,
    "TRAE",
    x0 + w * 0.51,
    y0 + h * 0.54 + sway * 0.42,
    facing,
    '900 8.4px "Arial Black", "Arial", sans-serif',
    c.flagInk,
    sway * 0.01,
    "center",
  );
  ctx.restore();
}

function drawCoffee(ctx, skin, pose, time, hand) {
  const c = skin.colors;
  const cx = hand.x + 1.5;
  const top = hand.y - 17.5;
  const bottom = top + 22.5;

  // 咖啡热气（两条柔和曲线）
  ctx.save();
  ctx.lineCap = "round";
  for (let i = 0; i < 2; i += 1) {
    const sx = cx - 3.6 + i * 6.2;
    const phase = time * 2.3 + i * 1.9;
    const rise = 9 + Math.sin(phase * 0.7 + i) * 2 + (pose.airTrail ? 2 : 0);
    ctx.globalAlpha = 0.5 + 0.18 * Math.sin(phase + i);
    ctx.strokeStyle = c.steam;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(sx, top - 5.5);
    ctx.bezierCurveTo(
      sx - 3.4 + Math.sin(phase) * 2.2,
      top - 5.5 - rise * 0.45,
      sx + 3.4 + Math.cos(phase) * 2.2,
      top - 5.5 - rise * 0.75,
      sx + Math.sin(phase * 0.8) * 1.8,
      top - 5.5 - rise,
    );
    ctx.stroke();
  }
  ctx.restore();

  // 杯身（上宽下窄，圆角杯底）
  ctx.beginPath();
  ctx.moveTo(cx - 8.4, top);
  ctx.lineTo(cx + 8.4, top);
  ctx.lineTo(cx + 6.2, bottom - 2);
  ctx.quadraticCurveTo(cx, bottom + 1.2, cx - 6.2, bottom - 2);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, cx - 8, top, cx + 8, bottom, [
    [0, c.cupLight],
    [0.55, c.cup],
    [1, c.cupDark],
  ]);
  ctx.fill();
  ctx.strokeStyle = "rgba(94,62,32,0.25)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // 牛皮纸杯套
  ctx.beginPath();
  ctx.moveTo(cx - 7.7, top + 6.6);
  ctx.lineTo(cx + 7.7, top + 6.6);
  ctx.lineTo(cx + 7, top + 15.2);
  ctx.lineTo(cx - 7, top + 15.2);
  ctx.closePath();
  ctx.fillStyle = linear(ctx, cx - 8, top + 6, cx + 8, top + 16, [
    [0, c.cupSleeveLight],
    [0.55, c.cupSleeve],
    [1, "#995a28"],
  ]);
  ctx.fill();
  // 杯套上的小闪光标
  drawSpark(ctx, cx, top + 10.9, 2.4, "rgba(255,244,220,0.86)");

  // 杯盖（分层）
  fillR(ctx, cx - 10.2, top - 4.8, 20.4, 5.4, 2.6, linear(ctx, cx - 10, 0, cx + 10, 0, [
    [0, c.lid],
    [0.55, c.lidLight],
    [1, c.lid],
  ]));
  fillR(ctx, cx - 7.8, top - 8.2, 15.6, 4.4, 2.2, c.lidLight);
  fillR(ctx, cx + 2.2, top - 11.2, 4.8, 4.2, 1.8, c.lid);
  fillR(ctx, cx - 8.7, top - 3, 6, 1.6, 0.8, "rgba(255,255,255,0.36)");

  // 杯身高光
  ctx.save();
  ctx.globalAlpha = 0.5;
  fillR(ctx, cx - 5.9, top + 1.8, 2.3, 17, 1.15, "rgba(255,255,255,0.75)");
  ctx.restore();

  // 搭在杯侧的拇指，让“拿着”更明确
  fillR(ctx, cx + 4.8, hand.y - 1.5, 8.2, 9, 3.6, linear(ctx, cx + 4, 0, cx + 13, 0, [
    [0, c.limb],
    [1, c.limbDark],
  ]));
}

// ---------------------------------------------------------------------------
// 对外绘制入口
// ---------------------------------------------------------------------------

/**
 * 在 Canvas 2D 上绘制一位 Trae 小人（无状态，可逐帧调用）。
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} [options]
 * @param {"hero"|"barista"|"scout"|object} [options.skin="hero"] 皮肤 id 或皮肤对象
 * @param {string} [options.action="idle"] idle | run | jump | fall | hit | cheer
 * @param {number} [options.time=0] 循环计时（秒）
 * @param {number} [options.actionTime] 当前动作计时（秒），默认等于 time
 * @param {number} [options.x=0] 脚底中心 X（画布坐标）
 * @param {number} [options.y=0] 脚底中心 Y（画布坐标）
 * @param {number} [options.scale=1] 缩放（1 ≈ 148px 高）
 * @param {1|-1} [options.facing=1] 朝向，-1 时水平翻转
 * @param {boolean} [options.shadow=true] 是否绘制脚下软阴影（跳跃时用 shadowScale 缩小）
 * @param {number} [options.shadowScale] 阴影缩放（默认随动作变化）
 * @param {number} [options.shadowAlpha=1] 阴影透明度系数
 */
export function drawTraeCharacter(ctx, options = {}) {
  if (!ctx || typeof ctx.save !== "function") {
    throw new TypeError("drawTraeCharacter 需要一个 CanvasRenderingContext2D");
  }
  const skin = resolveSkin(options.skin ?? "hero");
  const action = normalizeAction(options.action ?? "idle");
  const time = num(options.time, 0);
  const actionTime = num(options.actionTime, time);
  const facing = options.facing < 0 ? -1 : 1;
  const rawScale = num(options.scale, 1);
  const scale = rawScale > 0 ? rawScale : 1;
  const x = num(options.x, 0);
  const y = num(options.y, 0);
  const pose = buildPose(skin, action, time, actionTime);
  const shadow = options.shadow !== false;

  ctx.save();
  ctx.translate(x + pose.bodyX * scale, y);
  if (shadow) {
    drawGroundShadow(
      ctx,
      scale,
      num(options.shadowScale, pose.shadowScale),
      clamp(num(options.shadowAlpha, 1), 0, 1.5),
    );
  }

  ctx.scale(scale * facing, scale);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.save();
  ctx.translate(0, pose.bodyY);

  // 1) 角色后方：跑步扬尘 / 空中速度线 / 受击星爆
  drawBackFx(ctx, skin, pose, time, actionTime);

  // 2) 围巾尾巴、双腿、裤腰（不随上身倾斜，保证脚步落地）
  drawScarfTail(ctx, skin, pose, time);
  drawLeg(ctx, -1, pose.legBack, skin);
  drawLeg(ctx, 1, pose.legFront, skin);
  drawHips(ctx, skin);

  // 3) 上半身整体绕髋部前倾
  ctx.save();
  ctx.translate(0, -36);
  ctx.rotate(pose.tilt);
  ctx.translate(0, 36);

  const flagHand = skin.gear === "flag" ? armHandPosition(1, pose.armFront) : null;
  const coffeeHand = skin.gear === "coffee" ? armHandPosition(1, pose.armFront) : null;

  if (flagHand) drawFlag(ctx, skin, pose, time, flagHand, facing);
  drawArm(ctx, -1, pose.armBack, skin);
  drawTorso(ctx, skin);
  drawTorsoFront(ctx, skin, facing);
  drawNeck(ctx, skin);
  drawHead(ctx, skin, pose, time, facing);
  drawScarfWrap(ctx, skin, time);
  drawArm(ctx, 1, pose.armFront, skin);
  if (coffeeHand) drawCoffee(ctx, skin, pose, time, coffeeHand);
  ctx.restore();

  // 4) 角色前方：欢呼星星
  drawFrontFx(ctx, skin, pose, time);

  ctx.restore();
  ctx.restore();
}
