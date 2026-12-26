/**
 * trae-character.js — TRAE Friends 像素角色模块（独立、零依赖、Canvas 2D）
 *
 * 造型约定（v2 改版）：
 * - 角色只保留「正面显示器头 + 左右两条手臂」，不再绘制躯干、裤子、腿。
 * - 卡通像素风：40×40 逻辑像素网格、每套皮肤严格 6 色、无渐变 / 无矢量描边；
 *   绘制到画布时通过 40×40 离屏缓冲 + imageSmoothingEnabled=false 做最近邻放大。
 * - 一套头部 / 手臂 / 动作骨架 + 三套 6 色色板与装备：
 *     hero    白机壳、蓝袖、TRAE 胸牌挂坠（主角）
 *     barista 奶白机壳、橙袖、像素咖啡杯与热气（NPC / 皮肤）
 *     scout   炭黑机壳、红围巾、TRAE 绿旗（NPC / 皮肤）
 * - 位移完全不画腿：run 用整体前倾 + 双臂摆动 + 上下颠动表现；jump / fall 用抬臂 / 展臂。
 *
 * 快速接入：
 *   import { TraeCharacter } from "./trae-character.js";
 *   const hero = new TraeCharacter({ skin: "hero", scale: 10 }); // scale = 每个逻辑像素的边长
 *   // 每帧：
 *   hero.setMotion({ vx, vy, grounded }); // 自动在 idle / run / jump / fall 间切换并翻转朝向
 *   hero.update(dt);
 *   hero.draw(ctx, x, y);                  // (x, y) 为脚底基线中心
 *   // 即时反馈：
 *   hero.play("hit"); hero.play("cheer");
 */

export const PIXEL_GRID = 40;
export const CHARACTER_HEIGHT = PIXEL_GRID;
export const CHARACTER_ACTIONS = Object.freeze(["idle", "run", "jump", "fall", "hit", "cheer"]);
export const SKIN_IDS = Object.freeze(["hero", "barista", "scout"]);

/** 每套皮肤固定的 6 个色板槽位（索引 1..6 对应像素缓冲里的颜色编号） */
export const SKIN_COLOR_KEYS = Object.freeze(["paper", "shade", "screen", "primary", "secondary", "highlight"]);

/** 像素缓冲颜色编号（0 = 透明） */
export const PIXEL_COLORS = Object.freeze({
  paper: 1,
  shade: 2,
  screen: 3,
  primary: 4,
  secondary: 5,
  highlight: 6,
});

/** TRAE 旗面用的 3×5 像素字模（旗面文字不随朝向镜像） */
export const PIXEL_FONT = Object.freeze({
  T: Object.freeze(["###", ".#.", ".#.", ".#.", ".#."]),
  R: Object.freeze(["##.", "#.#", "##.", "#.#", "#.#"]),
  A: Object.freeze([".#.", "#.#", "###", "#.#", "#.#"]),
  E: Object.freeze(["###", "#..", "##.", "#..", "###"]),
});

const RUN_VX_THRESHOLD = 24;
const LOCK_SECONDS = Object.freeze({ hit: 0.5, cheer: 1.6 });
const GRID = PIXEL_GRID;
const C = PIXEL_COLORS;
const FLAG_TEXT_ANCHOR = Object.freeze({ x: 18, y: 3, width: 15, height: 5 });
const HEARTBEAT = Object.freeze({ idle: 3.4, blink: 0.22, run: 14.5, cheer: 9.5 });

// ---------------------------------------------------------------------------
// 皮肤：统一 6 色色板 + 装备参数
// ---------------------------------------------------------------------------

function createSkin(raw) {
  const palette = { ...raw.palette };
  for (const key of SKIN_COLOR_KEYS) {
    if (typeof palette[key] !== "string" || !/^#[0-9a-f]{6}$/i.test(palette[key])) {
      throw new TypeError(`皮肤 ${raw.id} 缺少合法的色板颜色 ${key}`);
    }
  }
  const unique = new Set(SKIN_COLOR_KEYS.map((key) => palette[key].toLowerCase()));
  if (unique.size < 4 || unique.size > 6) {
    throw new TypeError(`皮肤 ${raw.id} 的色板必须收敛到 4–6 色，当前 ${unique.size} 色`);
  }
  if (!["badge", "coffee", "flag"].includes(raw.gear)) {
    throw new TypeError(`皮肤 ${raw.id} 的装备类型不受支持：${raw.gear}`);
  }
  return Object.freeze({
    ...raw,
    palette: Object.freeze(palette),
  });
}

export const TRAE_SKINS = Object.freeze({
  hero: createSkin({
    id: "hero",
    name: "阿蓝",
    role: "主角",
    tagline: "白机壳 · 蓝袖 · TRAE 胸牌挂坠",
    gear: "badge",
    shell: "paper",
    eyeGlow: "highlight",
    accent: "#2F8FE8",
    palette: {
      paper: "#F4F1EA",
      shade: "#CBC5B8",
      screen: "#29231F",
      primary: "#2F8FE8",
      secondary: "#1B4C8C",
      highlight: "#FFD36B",
    },
  }),
  barista: createSkin({
    id: "barista",
    name: "小橙",
    role: "咖啡师",
    tagline: "奶白机壳 · 橙袖 · 咖啡杯",
    gear: "coffee",
    shell: "paper",
    eyeGlow: "highlight",
    accent: "#F29A2D",
    palette: {
      paper: "#FFF3DC",
      shade: "#E0CCA9",
      screen: "#2C221C",
      primary: "#F29A2D",
      secondary: "#7A4A2A",
      highlight: "#FFD36B",
    },
  }),
  scout: createSkin({
    id: "scout",
    name: "墨墨",
    role: "旗手",
    tagline: "炭黑机壳 · 红围巾 · TRAE 绿旗",
    gear: "flag",
    shell: "primary",
    eyeGlow: "shade",
    accent: "#8CDB3E",
    palette: {
      paper: "#FFF4DE",
      shade: "#5D5A68",
      screen: "#141318",
      primary: "#34333E",
      secondary: "#E43B32",
      highlight: "#8CDB3E",
    },
  }),
});

/** 把皮肤 id 解析为只读皮肤对象；也接受自定义 6 色色板对象 */
export function resolveSkin(skin = "hero") {
  if (typeof skin === "string") {
    const found = TRAE_SKINS[skin];
    if (!found) throw new Error(`未知的 Trae 皮肤：${skin}`);
    return found;
  }
  if (skin && typeof skin === "object" && skin.palette) {
    const paletteOk = SKIN_COLOR_KEYS.every((key) => typeof skin.palette[key] === "string");
    if (paletteOk) {
      const gear = ["badge", "coffee", "flag"].includes(skin.gear) ? skin.gear : "badge";
      return {
        shell: gear === "flag" ? "primary" : "paper",
        eyeGlow: gear === "flag" ? "shade" : "highlight",
        accent: skin.palette.primary,
        ...skin,
        gear,
        palette: skin.palette,
      };
    }
  }
  throw new TypeError("skin 必须是皮肤 id 或包含 6 色 palette 的皮肤对象");
}

/** 把任意输入归一化为合法动作名（未知值回退为 idle） */
export function normalizeAction(action) {
  return CHARACTER_ACTIONS.includes(action) ? action : "idle";
}

/** 纯函数：根据一帧运动状态推断动作（平台跳跃传 vx / vy / grounded 即可） */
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

  /** 由运动状态驱动动作与朝向；一次性动作播放期间不被打断 */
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

  /** @param {CanvasRenderingContext2D} ctx  @param {number} x  @param {number} y 脚底基线中心 */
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
// 像素缓冲小工具（全部是整数坐标操作，保证像素网格对齐）
// ---------------------------------------------------------------------------

function num(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function put(buf, x, y, color) {
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= GRID || py >= GRID) return;
  buf[py * GRID + px] = color;
}

/** 填充矩形：x, y 为左上角，w, h 为逻辑像素宽高（含端点内） */
function rect(buf, x, y, w, h, color) {
  for (let py = y; py < y + h; py += 1) {
    for (let px = x; px < x + w; px += 1) put(buf, px, py, color);
  }
}

/** 在 (cx, cy) 盖一个 size×size 的像素块 */
function block(buf, cx, cy, size, color) {
  const ax = Math.round(cx);
  const ay = Math.round(cy);
  const start = ax - Math.floor((size - 1) / 2);
  const top = ay - Math.floor((size - 1) / 2);
  rect(buf, start, top, size, size, color);
}

/** 粗像素线：沿两点连线连续盖章，用来画手臂与围巾尾巴 */
function stampLine(buf, x0, y0, x1, y1, size, color) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(1, Math.abs(dx), Math.abs(dy));
  for (let i = 0; i <= steps; i += 1) {
    block(buf, x0 + (dx * i) / steps, y0 + (dy * i) / steps, size, color);
  }
}

/** 像素字模：把 3×5 字符串按 1:1 写入缓冲，返回写入的像素坐标 */
function blitGlyphs(buf, glyphs, x, y, color) {
  for (let g = 0; g < glyphs.length; g += 1) {
    const rows = glyphs[g];
    for (let r = 0; r < rows.length; r += 1) {
      for (let c = 0; c < rows[r].length; c += 1) {
        if (rows[r][c] === "#") put(buf, x + g * 4 + c, y + r, color);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 动作姿态（全部是整数像素位移；不画腿，用整体弹跳 / 前倾 / 摆臂表达）
// ---------------------------------------------------------------------------

function buildPixelPose(skin, action, time, t) {
  const isFlag = skin.gear === "flag";
  const pose = {
    bobY: 0,
    shiftX: 0,
    lean: false,
    eyes: "diamond",
    handL: { x: 1, y: 32 },
    handR: { x: 34, y: 32 },
    flagHand: { x: 33, y: 15 },
    cup: { x: 34, y: 27 },
    tail: { x: 36, y: 37 },
    badgeX: 0,
  };

  if (action === "idle") {
    const breath = Math.sin(time * 2.4);
    pose.bobY = breath > 0.3 ? -1 : 0;
    pose.handL.y = 32;
    pose.handR.y = 32;
    pose.tail = { x: 36, y: 37 };
    pose.cup = { x: 34, y: 27 };
    pose.badgeX = breath < -0.5 ? -1 : 0;
    // 约每 3.4 秒眨一次眼
    const cycle = time % HEARTBEAT.idle;
    pose.eyes = cycle > HEARTBEAT.idle - HEARTBEAT.blink ? "closed" : "diamond";
  } else if (action === "run") {
    const phase = time * HEARTBEAT.run;
    const step = Math.sin(phase);
    pose.bobY = Math.sin(phase * 2) > 0 ? -1 : 0;
    pose.lean = true;
    // 左臂自由摆动；右臂只在主角身上摆动，咖啡师 / 旗手的右臂留给装备
    pose.handL = { x: 1, y: 31 - Math.round(Math.max(0, -step) * 8) };
    pose.handR = { x: 33, y: 31 - Math.round(Math.max(0, step) * 8) };
    pose.tail = { x: 36, y: 28 };
    pose.cup = { x: 34, y: 27 };
    pose.badgeX = Math.round(step);
  } else if (action === "jump") {
    pose.bobY = -1;
    pose.handL = { x: 1, y: 14 };
    pose.handR = { x: 34, y: 14 };
    pose.flagHand = { x: 33, y: 15 };
    pose.cup = { x: 34, y: 22 };
    pose.tail = { x: 36, y: 28 };
    pose.badgeX = 1;
  } else if (action === "fall") {
    const wob = Math.sin(time * 12) > 0 ? 0 : 1;
    pose.bobY = 0;
    pose.handL = { x: 0, y: 22 + wob };
    pose.handR = { x: 35, y: 22 + (1 - wob) };
    pose.flagHand = { x: 33, y: 15 };
    pose.cup = { x: 34, y: 24 + wob };
    pose.tail = { x: 36, y: 26 + wob };
  } else if (action === "hit") {
    const k = 1 - clamp(t / 0.5, 0, 1);
    pose.shiftX = k > 0.25 ? Math.round(Math.sin(t * 58)) : 0;
    pose.eyes = "hurt";
    pose.handL = { x: 1, y: 28 };
    pose.handR = { x: 34, y: 28 };
    pose.flagHand = { x: 33, y: 15 };
    pose.cup = { x: 34, y: 28 };
    pose.tail = { x: 36, y: 27 };
    pose.badgeX = pose.shiftX;
  } else if (action === "cheer") {
    const wave = Math.sin(t * HEARTBEAT.cheer);
    const bounce = Math.abs(wave);
    pose.bobY = isFlag ? (bounce > 0.55 ? -1 : 0) : bounce > 0.55 ? -2 : bounce > 0.18 ? -1 : 0;
    pose.eyes = "happy";
    pose.handL = { x: 1, y: 14 + Math.max(0, Math.round(Math.sin(t * HEARTBEAT.cheer) * 2)) };
    pose.handR = { x: 34, y: 14 + Math.max(0, Math.round(Math.cos(t * HEARTBEAT.cheer) * 2)) };
    pose.flagHand = { x: 33, y: 15 };
    pose.cup = { x: 34, y: 17 + (bounce > 0.55 ? 1 : 0) };
    pose.tail = { x: 36, y: 27 + (bounce > 0.55 ? 1 : 0) };
    pose.badgeX = Math.round(wave);
  }

  return pose;
}

/** 前倾：run 时按行做像素错切，越靠上越向面朝方向探出（最多 3px） */
function leanShift(y, pose) {
  if (!pose.lean) return 0;
  return clamp(Math.round((31 - y) * 0.13), 0, 3);
}

// ---------------------------------------------------------------------------
// 像素部件
// ---------------------------------------------------------------------------

/** 显示器头：1px 倒角外框 + 机壳前脸 + 深色屏幕 + 下巴槽位与 1px 指示灯 */
function drawHead(buf, skin) {
  const shell = skin.shell === "primary" ? C.primary : C.paper;

  // 外框（shade）：四个角各缺 1px，形成像素圆角
  rect(buf, 6, 12, 28, 19, C.shade); // x 6..33, y 12..30
  rect(buf, 7, 11, 26, 21, C.shade); // x 7..32, y 11..31
  // 前脸（hero / barista 为白机壳，scout 为炭黑机壳）
  rect(buf, 7, 12, 26, 19, shell); // x 7..32, y 12..30
  rect(buf, 8, 11, 24, 1, shell); // 顶部高光面
  // 屏幕：切角矩形 x 9..30, y 15..27
  rect(buf, 10, 15, 20, 13, C.screen);
  rect(buf, 9, 16, 22, 11, C.screen);
  // 下巴槽位与 1px 指示灯
  rect(buf, 18, 29, 4, 1, C.shade);
  put(buf, 28, 29, C.highlight);
}

/** 双菱形发光眼 + 眨眼 / 笑眼 / X 眼 */
function drawEyes(buf, skin, eyes) {
  const centers = [14, 25];
  const glow = skin.eyeGlow === "shade" ? C.shade : C.highlight;

  if (eyes === "closed") {
    for (const ex of centers) rect(buf, ex - 2, 21, 5, 1, C.paper);
    return;
  }

  if (eyes === "happy") {
    // 7×3 像素笑眼：..###../.#...#./#.....#
    for (const ex of centers) {
      for (let i = -1; i <= 1; i += 1) put(buf, ex + i, 19, C.paper);
      put(buf, ex - 2, 20, C.paper);
      put(buf, ex + 2, 20, C.paper);
      put(buf, ex - 3, 21, C.paper);
      put(buf, ex + 3, 21, C.paper);
    }
    return;
  }

  if (eyes === "hurt") {
    const pattern = ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"];
    for (const ex of centers) {
      for (let r = 0; r < 5; r += 1) {
        for (let c = 0; c < 5; c += 1) {
          if (pattern[r][c] === "#") put(buf, ex - 2 + c, 19 + r, C.paper);
        }
      }
    }
    return;
  }

  // 普通状态：7×7 实心菱形 + 1px 发光描边（总 9×9，左右各留 1px 屏幕边距）
  const haloWidths = [1, 3, 5, 7, 9, 7, 5, 3, 1];
  const coreWidths = [1, 3, 5, 7, 5, 3, 1];
  for (const ex of centers) {
    for (let r = 0; r < haloWidths.length; r += 1) {
      const w = haloWidths[r];
      rect(buf, ex - Math.floor(w / 2), 17 + r, w, 1, glow);
    }
    for (let r = 0; r < coreWidths.length; r += 1) {
      const w = coreWidths[r];
      rect(buf, ex - Math.floor(w / 2), 18 + r, w, 1, C.paper);
    }
  }
}

/** 自由手臂：袖子像素线 + 1px 袖口 + 5×5 白手套（底边 1px 阴影） */
function drawFreeArm(buf, skin, side, hand) {
  const shoulder = side < 0 ? { x: 6, y: 23 } : { x: 33, y: 23 };
  const hx = hand.x;
  const hy = hand.y;
  const cx = hx + 2;
  const cy = hy + 2;
  stampLine(buf, shoulder.x, shoulder.y, cx, cy, 5, C.primary);
  rect(buf, hx, hy - 1, 5, 1, C.secondary);
  rect(buf, hx, hy, 5, 5, C.paper);
  rect(buf, hx, hy + 4, 5, 1, C.shade);
}

/** 咖啡师右臂袖子（手和杯子稍后绘制在头部前方；4px 细袖给热气和杯子让出空间） */
function drawSleeveOnly(buf, target) {
  const shoulder = { x: 33, y: 23 };
  stampLine(buf, shoulder.x, shoulder.y, target.x, target.y, 4, C.primary);
}

/** 墨墨的像素绿旗：旗面按列 1px 波动 + 2px 旗杆 + 金/白顶珠 */
function drawFlagBack(buf, skin, pose, time) {
  // 旗面 x 17..33，y 2..9（高 8px），逐列上下错 1px 形成飘动
  for (let x = 17; x <= 33; x += 1) {
    const wave = clamp(Math.round(Math.sin(time * 5 + (x - 17) * 0.55) * 1.1), -1, 1);
    rect(buf, x, 2 + wave, 1, 8, C.highlight);
  }
  // 旗杆（shade）与顶珠（paper）
  rect(buf, 34, 2, 2, 24, C.shade);
  rect(buf, 34, 1, 2, 2, C.paper);
}

/** 旗面 TRAE 像素字：在整帧镜像 / 前倾之后按行重新投影，保证文字永远正向可读 */
function overlayFlagText(frame, pose, facing) {
  const glyphs = ["T", "R", "A", "E"].map((ch) => PIXEL_FONT[ch]);
  for (let r = 0; r < FLAG_TEXT_ANCHOR.height; r += 1) {
    const canonicalY = FLAG_TEXT_ANCHOR.y + r;
    const shift = leanShift(canonicalY, pose) + pose.shiftX;
    const startX = facing > 0 ? FLAG_TEXT_ANCHOR.x + shift : GRID - 1 - (FLAG_TEXT_ANCHOR.x + FLAG_TEXT_ANCHOR.width - 1 + shift);
    const screenY = canonicalY + pose.bobY;
    for (let g = 0; g < glyphs.length; g += 1) {
      const row = glyphs[g][r];
      for (let c = 0; c < 3; c += 1) {
        if (row[c] === "#") put(frame, startX + g * 4 + c, screenY, C.screen);
      }
    }
  }
}

/** 主角胸牌：下巴挂绳 + 暖黄挂扣 + 蓝顶白卡 + 3×5 像素 TRAE，可随动作左右轻摆 */
function drawBadge(buf, skin, pose) {
  const ox = pose.badgeX;
  // 挂绳扣在显示器下边框（row 31）
  put(buf, 22 + ox, 31, C.secondary);
  put(buf, 23 + ox, 31, C.secondary);
  put(buf, 27 + ox, 31, C.secondary);
  put(buf, 28 + ox, 31, C.secondary);
  // 卡面：1px 阴影外框 + 白底 + 蓝顶条
  rect(buf, 17 + ox, 32, 17, 8, C.shade);
  rect(buf, 18 + ox, 32, 15, 7, C.paper);
  rect(buf, 18 + ox, 32, 15, 1, C.primary);
  // 挂扣压在蓝条中央
  rect(buf, 24 + ox, 31, 2, 2, C.highlight);
  // TRAE 3×5 像素字（15×5，正好填满卡面内宽）
  const glyphs = ["T", "R", "A", "E"].map((ch) => PIXEL_FONT[ch]);
  blitGlyphs(buf, glyphs, 18 + ox, 33, C.secondary);
}

/** 小橙的像素咖啡杯：杯盖 + 杯身 + 牛皮纸杯套 + 热气 + 握杯小手 */
function drawCoffeeGear(buf, skin, pose, time) {
  const cup = pose.cup;
  const x = cup.x;
  const y = cup.y;

  // 热气：3 颗奶白像素上下错开、左右微摆地向上飘（位于杯口正上方，避开手臂）
  const steamCols = [1, 3, 2];
  for (let i = 0; i < 3; i += 1) {
    const phase = (time * 1.35 + i * 0.34) % 1;
    if (phase > 0.82) continue;
    const row = y - 2 - Math.floor(phase * 5);
    const col = x + steamCols[i] + (phase > 0.5 ? 1 : 0);
    put(buf, col, row, C.paper);
  }

  // 杯身 6×9 像素图：杯盖 + 杯身 + 牛皮纸杯套（带 2px 暖黄小星），整只杯子在头部右侧完整露出
  const rows = [
    "..##..",
    ".####.",
    "######",
    ".####.",
    ".####.",
    ".#**#.",
    ".####.",
    ".####.",
    "..##..",
  ];
  for (let r = 0; r < rows.length; r += 1) {
    for (let c = 0; c < rows[r].length; c += 1) {
      const ch = rows[r][c];
      if (ch === ".") continue;
      let color = C.paper;
      if (r === 2) color = C.shade; // 杯盖卷边
      else if (r >= 4 && r <= 6) color = ch === "*" ? C.highlight : C.secondary; // 牛皮纸杯套
      put(buf, x + c, y + r, color);
    }
  }

  // 握杯的小手（3×5 白手套，托在杯身右下，不挡住杯盖与杯套主体）
  const hx = x + 3;
  const hy = y + 5;
  rect(buf, hx, hy, 3, 5, C.paper);
  rect(buf, hx, hy + 4, 3, 1, C.shade);
}

/** 墨墨的像素红围巾：绕下巴的围巾带 + 侧边围巾结 + 随动作摆动的像素尾巴 */
function drawScarf(buf, skin, pose) {
  // 尾巴（从围巾结向右后方甩出，先画尾巴再压上围巾带 / 结）
  stampLine(buf, 30, 33, pose.tail.x, pose.tail.y, 4, C.secondary);
  // 围巾带：x 9..30, y 31..33
  rect(buf, 9, 31, 22, 3, C.secondary);
  // 像素折痕 / 高光
  put(buf, 14, 32, C.shade);
  put(buf, 21, 32, C.shade);
  // 围巾结：x 28..31, y 31..34
  rect(buf, 28, 31, 4, 4, C.secondary);
  put(buf, 29, 32, C.paper);
  put(buf, 30, 33, C.paper);
}

// ---------------------------------------------------------------------------
// 纯函数：生成一帧 40×40 像素缓冲
// ---------------------------------------------------------------------------

/**
 * 生成一帧像素数据（不依赖 DOM / Canvas，方便单测与离线导出 sprite sheet）。
 *
 * @param {object} [options]
 * @param {"hero"|"barista"|"scout"|object} [options.skin="hero"]
 * @param {string} [options.action="idle"]
 * @param {number} [options.time=0] 循环计时（秒）
 * @param {number} [options.actionTime] 当前动作计时（秒），默认等于 time
 * @param {1|-1} [options.facing=1] 朝向，-1 时整帧水平镜像（旗面 TRAE 文字保持正向）
 * @returns {{ width: number, height: number, pixels: Uint8Array, usedColors: string[] }}
 */
export function buildTraeFrame(options = {}) {
  const skin = resolveSkin(options.skin ?? "hero");
  const action = normalizeAction(options.action ?? "idle");
  const time = num(options.time, 0);
  const actionTime = num(options.actionTime, time);
  const facing = options.facing < 0 ? -1 : 1;
  const pose = buildPixelPose(skin, action, time, actionTime);

  const raw = new Uint8Array(GRID * GRID);
  const isHero = skin.gear === "badge";
  const isCoffee = skin.gear === "coffee";
  const isFlag = skin.gear === "flag";

  if (isFlag) drawFlagBack(raw, skin, pose, time);
  drawFreeArm(raw, skin, -1, pose.handL);
  if (isHero) {
    drawFreeArm(raw, skin, 1, pose.handR);
  } else if (isFlag) {
    drawFreeArm(raw, skin, 1, pose.flagHand);
  } else if (isCoffee) {
    // 待机 / 奔跑 / 受击：袖子贴着机壳向下接到咖啡杯；跳跃 / 下落 / 欢呼：杯子举高，袖子从杯底露出
    const raisedCup = action === "jump" || action === "fall" || action === "cheer";
    drawSleeveOnly(raw, raisedCup ? { x: 37, y: pose.cup.y + 9 } : { x: 35, y: pose.cup.y + 4 });
  }

  drawHead(raw, skin);
  drawEyes(raw, skin, pose.eyes);

  if (isHero) drawBadge(raw, skin, pose);
  if (isCoffee) drawCoffeeGear(raw, skin, pose, time);
  if (isFlag) drawScarf(raw, skin, pose);

  // 整帧变换：上下颠动 + 受击横移 + run 前倾错切 + 朝向镜像
  const frame = new Uint8Array(GRID * GRID);
  for (let y = 0; y < GRID; y += 1) {
    const rowShift = leanShift(y, pose) + pose.shiftX;
    const outY = y + pose.bobY;
    if (outY < 0 || outY >= GRID) continue;
    for (let x = 0; x < GRID; x += 1) {
      const color = raw[y * GRID + x];
      if (!color) continue;
      const sx = x + rowShift;
      const outX = facing > 0 ? sx : GRID - 1 - sx;
      if (outX < 0 || outX >= GRID) continue;
      frame[outY * GRID + outX] = color;
    }
  }

  if (isFlag) overlayFlagText(frame, pose, facing);

  const used = new Set();
  for (let i = 0; i < frame.length; i += 1) {
    if (frame[i]) used.add(SKIN_COLOR_KEYS[frame[i] - 1]);
  }

  return {
    width: GRID,
    height: GRID,
    pixels: frame,
    usedColors: SKIN_COLOR_KEYS.filter((key) => used.has(key)),
  };
}

// ---------------------------------------------------------------------------
// 绘制：40×40 离屏缓冲 → 最近邻放大
// ---------------------------------------------------------------------------

let scratch = null;

function getScratch() {
  if (typeof document === "undefined" || typeof document.createElement !== "function") return null;
  if (!scratch) {
    const surface = document.createElement("canvas");
    surface.width = GRID;
    surface.height = GRID;
    const context = surface.getContext("2d");
    if (!context) return null;
    scratch = { surface, context, image: context.createImageData(GRID, GRID) };
  }
  return scratch;
}

const rgbCache = new Map();

function hexToRgb(hex) {
  const cached = rgbCache.get(hex);
  if (cached) return cached;
  const value = Number.parseInt(hex.slice(1), 16);
  const rgb = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  rgbCache.set(hex, rgb);
  return rgb;
}

function drawPixelShadow(ctx, x, y, cell, color, shadowScale, alpha) {
  const bars = [
    [26, 0.4],
    [20, 1.3],
    [13, 2.2],
  ];
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1.5) * 0.22;
  ctx.fillStyle = color;
  for (const [width, top] of bars) {
    const w = width * cell * shadowScale;
    ctx.fillRect(Math.round(x - w / 2), Math.round(y + top * cell * shadowScale), Math.round(w), Math.max(1, Math.round(cell * 0.85 * shadowScale)));
  }
  ctx.restore();
}

/**
 * 在 Canvas 2D 上绘制一位像素 Trae 小人。
 * 浏览器环境使用 40×40 离屏缓冲 + imageSmoothingEnabled=false 最近邻放大；
 * 无 DOM 环境（如 Node 单测）自动退化为逐像素 fillRect，保持同一套像素结果。
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} [options]
 * @param {"hero"|"barista"|"scout"|object} [options.skin="hero"]
 * @param {string} [options.action="idle"] idle | run | jump | fall | hit | cheer
 * @param {number} [options.time=0]
 * @param {number} [options.actionTime]
 * @param {number} [options.x=0] 脚底基线中心 X
 * @param {number} [options.y=0] 脚底基线中心 Y
 * @param {number} [options.scale=1] 每个逻辑像素的边长；整数最锐利（例如 10 → 角色 400×400）
 * @param {1|-1} [options.facing=1]
 * @param {boolean} [options.shadow=true] 是否绘制 3 行像素投影
 * @param {number} [options.shadowScale=1]
 * @param {number} [options.shadowAlpha=1]
 */
export function drawTraeCharacter(ctx, options = {}) {
  if (!ctx || typeof ctx.fillRect !== "function") {
    throw new TypeError("drawTraeCharacter 需要一个 CanvasRenderingContext2D");
  }
  const skin = resolveSkin(options.skin ?? "hero");
  const frame = buildTraeFrame({
    skin,
    action: options.action ?? "idle",
    time: options.time,
    actionTime: options.actionTime,
    facing: options.facing,
  });
  const rawScale = num(options.scale, 1);
  const cell = rawScale > 0 ? rawScale : 1;
  const x = num(options.x, 0);
  const y = num(options.y, 0);
  const left = x - (GRID / 2) * cell;
  const top = y - GRID * cell;

  if (options.shadow !== false) {
    drawPixelShadow(
      ctx,
      x,
      y,
      cell,
      skin.palette.screen,
      clamp(num(options.shadowScale, 1), 0.2, 1.5),
      num(options.shadowAlpha, 1),
    );
  }

  const surface = getScratch();
  if (surface) {
    const { data } = surface.image;
    for (let i = 0; i < frame.pixels.length; i += 1) {
      const color = frame.pixels[i];
      const offset = i * 4;
      if (!color) {
        data[offset + 3] = 0;
        continue;
      }
      const [r, g, b] = hexToRgb(skin.palette[SKIN_COLOR_KEYS[color - 1]]);
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = 255;
    }
    surface.context.putImageData(surface.image, 0, 0);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(surface.surface, left, top, GRID * cell, GRID * cell);
    ctx.restore();
    return;
  }

  // Node / 无 DOM 回退：逐像素 fillRect，保证结果与浏览器最近邻放大一致
  for (let py = 0; py < GRID; py += 1) {
    for (let px = 0; px < GRID; px += 1) {
      const color = frame.pixels[py * GRID + px];
      if (!color) continue;
      ctx.fillStyle = skin.palette[SKIN_COLOR_KEYS[color - 1]];
      ctx.fillRect(left + px * cell, top + py * cell, cell, cell);
    }
  }
}
