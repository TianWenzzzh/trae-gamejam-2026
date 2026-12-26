/**
 * background.js — 像素风远山云海背景模块（独立、零依赖、纯 ES Module）
 *
 * 视觉语言对齐官方 PPT：天蓝渐变 + 白色半调圆点 / 蓝灰远山 / 云海云带 / 奶白岩石山顶 + 草绿点缀。
 * 约束：逻辑分辨率 960×540、8 色板、8×8 Bayer 抖动过渡、所有绘制坐标取整。
 *
 * 用法：
 *   import { createBackground } from "./background.js";
 *   const bg = createBackground({ seed: 20261226 });
 *   bg.draw(ctx, timeSeconds, { scrollX: cam.x });   // 每帧在平台/角色之前调用
 *   const y = bg.getSurfaceY(screenX, cam.x);        // 平台吸附到岩石台阶
 *
 * 图层顺序（由远到近）：天空+半调 → 远山×3 → 云带(后) → 云带(中) → 岩石山体+草 → 云海(前)。
 * 静态图层只在 createBackground 时烘焙一次，每帧只做整数坐标 drawImage。
 */

export const BG_WIDTH = 960;
export const BG_HEIGHT = 540;
export const BG_SEED = 20261226;

/** 8 色板：天空 2 色 + 云白 + 远山 2 蓝灰 + 岩石 2 色 + 草绿 */
export const BG_PALETTE = Object.freeze({
  skyDeep: "#3F9FE0",
  skyLight: "#BFE4FF",
  cloud: "#FFFFFF",
  haze: "#9BBCDD",
  ridge: "#6D90BE",
  rockLight: "#F1EADB",
  rockShade: "#B9B2A4",
  grass: "#93B94F",
});

// --- 8×8 Bayer 抖动矩阵 ---
const BAYER8 = new Uint8Array([
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
]);

/** Bayer 阈值，返回 (0, 1) 区间的整数格点阈值 */
export function bayer(x, y) {
  return (BAYER8[((y & 7) << 3) | (x & 7)] + 0.5) / 64;
}

// --- 固定种子随机 / 噪声 ---
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashInt(n, seed) {
  let h = Math.imul(n | 0, 0x27d4eb2d) ^ Math.imul(seed | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hash2(x, y, seed) {
  return hashInt(Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263), seed);
}

function noise1(x, seed) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hashInt(i, seed) * (1 - u) + hashInt(i + 1, seed) * u;
}

function noise2(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// --- 远山：固定种子 + 可平铺（周期噪声） ---
const RIDGE_TILE_W = 1440;

export const BG_RIDGES = Object.freeze([
  Object.freeze({ id: "far", parallax: 0.05, baseY: 316, amp: 84, freq: 0.0036, seed: 0x51a7, octaves: 3, tone: "far" }),
  Object.freeze({ id: "mid", parallax: 0.09, baseY: 336, amp: 92, freq: 0.0050, seed: 0x9c3d, octaves: 3, tone: "mid" }),
  Object.freeze({ id: "near", parallax: 0.15, baseY: 358, amp: 84, freq: 0.0072, seed: 0xe1b9, octaves: 3, tone: "near" }),
]);

/**
 * 山脊高度（屏幕 y，整数）。
 * 默认按 RIDGE_TILE_W 周期平铺，保证横向滚动无缝；layer.period = 0 时退化为普通一维噪声。
 */
export function ridgeY(x, layer) {
  const period = layer.period ?? RIDGE_TILE_W;
  let px = x;
  if (period > 0) px = ((x % period) + period) % period;
  const seed = layer.seed ?? BG_SEED;
  const octaves = layer.octaves ?? 3;
  let sum = 0;
  let norm = 0;
  let amp = 1;
  let freq = layer.freq;
  for (let o = 0; o < octaves; o += 1) {
    let n;
    if (period > 0) {
      const a = (px / period) * Math.PI * 2;
      const r = (period * freq) / (Math.PI * 2);
      n = noise2(Math.cos(a) * r + 64, Math.sin(a) * r + 64, seed + o * 1013);
    } else {
      n = noise1(px * freq, seed + o * 1013);
    }
    // 脊状噪声：在噪声中值处形成尖峰；0.85 次幂让山峰更宽厚
    const ridge = 1 - Math.pow(Math.abs(2 * n - 1), 0.85);
    sum += ridge * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.13;
  }
  return Math.round(layer.baseY - (sum / norm) * layer.amp);
}

// --- 近景岩石山体：三段可站立台阶，和攀爬平台衔接 ---
const ROCK_EXTRA = 420; // 横向视差余量
const ROCK_WIDTH = BG_WIDTH + ROCK_EXTRA;
const ROCK_START_X = 428;

export const BG_LEDGES = Object.freeze([
  Object.freeze({ id: "low", x0: 492, x1: 604, y: 450 }),
  Object.freeze({ id: "mid", x0: 636, x1: 724, y: 404 }),
  Object.freeze({ id: "summit", x0: 796, x1: 948, y: 338 }),
]);

// 岩体轮廓控制点（左→右）：左侧陡崖 → 低台 → 中台 → 山顶平台 → 右侧背光下坡
const ROCK_CONTROLS = [
  [428, 540],
  [444, 526],
  [458, 510],
  [472, 488],
  [484, 468],
  [492, 450],
  [604, 450],
  [618, 440],
  [630, 424],
  [636, 404],
  [724, 404],
  [740, 392],
  [756, 376],
  [772, 358],
  [786, 346],
  [796, 338],
  [948, 338],
  [964, 346],
  [984, 360],
  [1010, 376],
  [1040, 394],
  [1080, 412],
  [1130, 430],
  [1190, 448],
  [1260, 470],
  [1340, 498],
  [1379, 522],
];

function rockBaseY(x) {
  const last = ROCK_CONTROLS[ROCK_CONTROLS.length - 1][0];
  if (x < ROCK_START_X || x > last) return null;
  let i = 0;
  while (i < ROCK_CONTROLS.length - 2 && x >= ROCK_CONTROLS[i + 1][0]) i += 1;
  const [x0, y0] = ROCK_CONTROLS[i];
  const [x1, y1] = ROCK_CONTROLS[i + 1];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}

/** 岩石表面高度（整数屏幕 y，scrollX = 0 时的基准构图）；岩石范围外返回 null */
export function rockSurfaceY(x) {
  const xi = Math.round(x);
  if (!Number.isFinite(xi) || xi < ROCK_START_X || xi >= ROCK_WIDTH) return null;
  for (const ledge of BG_LEDGES) {
    if (xi >= ledge.x0 && xi <= ledge.x1) return ledge.y;
  }
  const base = rockBaseY(xi);
  const rough = Math.round((hashInt(xi, 0x70c4) - 0.5) * 3.2);
  return Math.round(base + rough);
}

// --- 云海云带配置（后 / 中 / 前 三层积云带，横向可平铺） ---
const CLOUD_BANDS = [
  {
    id: "back", y: 290, height: 88, baseTop: 24, undulate: 12,
    big: 14, bigRMin: 16, bigRMax: 36, bigDrop: 14, jitter: 9,
    towers: 5, towerRMin: 18, towerRMax: 30, towerDrop: 8,
    small: 26, smallRMin: 8, smallRMax: 18,
    thickness: 64, tone: 0.84, whiteCut: 0.52, hazeCut: 0.34, fadeCut: 0.16, bottomFill: false,
    speed: 3, parallax: 0.14, seed: 0x11c0,
  },
  {
    id: "mid", y: 314, height: 134, baseTop: 28, undulate: 12,
    big: 16, bigRMin: 22, bigRMax: 46, bigDrop: 16, jitter: 11,
    towers: 6, towerRMin: 22, towerRMax: 38, towerDrop: 10,
    small: 30, smallRMin: 9, smallRMax: 22,
    thickness: 108, tone: 0.95, whiteCut: 0.52, hazeCut: 0.34, fadeCut: 0.16, bottomFill: false,
    speed: 6, parallax: 0.22, seed: 0x22c1,
  },
  {
    id: "low", y: 368, height: 112, baseTop: 30, undulate: 12,
    big: 15, bigRMin: 20, bigRMax: 42, bigDrop: 14, jitter: 10,
    towers: 5, towerRMin: 20, towerRMax: 34, towerDrop: 9,
    small: 24, smallRMin: 9, smallRMax: 20,
    thickness: 92, tone: 0.9, whiteCut: 0.52, hazeCut: 0.34, fadeCut: 0.16, bottomFill: false,
    speed: 8, parallax: 0.28, seed: 0x2ac5,
  },
  {
    id: "front", y: 444, height: 96, baseTop: 30, undulate: 12,
    big: 16, bigRMin: 24, bigRMax: 50, bigDrop: 14, jitter: 11,
    towers: 6, towerRMin: 22, towerRMax: 38, towerDrop: 10,
    small: 28, smallRMin: 10, smallRMax: 24,
    thickness: 80, tone: 1, whiteCut: 0.52, hazeCut: 0.34, fadeCut: 0.16, bottomFill: true,
    speed: 10, parallax: 0.34, seed: 0x33c2,
  },
];

const DEFAULT_PARALLAX = Object.freeze({ rock: 0.45 });

// --- 像素缓冲工具（所有像素都是色板色，抖动过渡用 Bayer 阈值决定） ---
function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function rgbPack([r, g, b]) {
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

function blendWhite(c, a) {
  const r = c & 255;
  const g = (c >> 8) & 255;
  const b = (c >> 16) & 255;
  const rr = Math.round(r + (255 - r) * a);
  const gg = Math.round(g + (255 - g) * a);
  const bb = Math.round(b + (255 - b) * a);
  return ((255 << 24) | (bb << 16) | (gg << 8) | rr) >>> 0;
}

function makeCanvas(w, h) {
  if (typeof document !== "undefined" && document.createElement) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  throw new Error("background.js 需要 Canvas 环境（浏览器主线程或 OffscreenCanvas）");
}

function createLayer(w, h) {
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(w, h);
  const px = new Uint32Array(img.data.buffer);
  return {
    canvas,
    px,
    w,
    h,
    flush() {
      ctx.putImageData(img, 0, 0);
      return canvas;
    },
  };
}

// --- 图层 1：天空竖向渐变 + 白色半调圆点 ---
function buildSkyLayer(pal) {
  const { px, w, h, flush } = createLayer(BG_WIDTH, BG_HEIGHT);
  const deep = rgbPack(hexToRgb(pal.skyDeep));
  const light = rgbPack(hexToRgb(pal.skyLight));
  const SPAN = 430; // 渐变在远山脚下收束为纯浅天蓝
  for (let y = 0; y < h; y += 1) {
    const t = Math.min(1, y / SPAN);
    const rowOffset = ((y >> 3) & 1) << 2; // 隔行错位 4px，形成斜向半调点阵
    for (let x = 0; x < w; x += 1) {
      let c = t > bayer(x, y) ? light : deep;
      // 2×2 像素圆点，8px 网格；透明度随高度衰减
      if (((x + rowOffset) & 7) < 2 && (y & 7) < 2) {
        const a = (0.24 - 0.16 * t) * (0.82 + 0.18 * (1 - x / w));
        c = blendWhite(c, a);
      }
      px[y * w + x] = c;
    }
  }
  return flush();
}

// --- 图层 2：远山三层（越远越淡） ---
function buildRidgeLayer(layer, pal) {
  const { px, w, h, flush } = createLayer(RIDGE_TILE_W, BG_HEIGHT);
  const haze = rgbPack(hexToRgb(pal.haze));
  const ridge = rgbPack(hexToRgb(pal.ridge));
  const light = rgbPack(hexToRgb(pal.skyLight));
  const periodic = { ...layer, period: RIDGE_TILE_W };
  for (let x = 0; x < w; x += 1) {
    const ry = ridgeY(x, periodic);
    for (let y = Math.max(0, ry); y < h; y += 1) {
      const d = y - ry;
      const b = bayer(x, y);
      let c;
      if (layer.tone === "far") {
        // 最远层：浅蓝灰 / 浅天蓝 抖动，整体最淡
        const p = 0.42 + Math.min(0.24, d * 0.0024);
        c = b < p ? haze : light;
      } else if (layer.tone === "mid") {
        // 中间层：蓝灰实色，山脊受光边 + 向下沉入更深蓝灰
        if (d < 2) {
          c = b < 0.5 ? light : haze;
        } else {
          const p = d > 30 ? Math.min(0.5, (d - 30) * 0.004) : 0;
          c = b < p ? ridge : haze;
        }
      } else {
        // 最近层：深蓝灰实色，受光边 + 山脚融入雾气
        if (d < 2) {
          c = b < 0.55 ? haze : ridge;
        } else {
          const p = d > 44 ? Math.min(0.4, (d - 44) * 0.0035) : 0;
          c = b < p ? haze : ridge;
        }
      }
      px[y * w + x] = c;
    }
  }
  return flush();
}

// --- 图层 3：奶白/浅灰岩石山体 + 草绿点缀 ---
function paintGrass(px, w, h, colors) {
  const { grass, shade } = colors;
  const put = (x, y, c) => {
    if (x >= 0 && x < w && y >= 0 && y < h) px[y * w + x] = c;
  };
  const rng = mulberry32(0x6a55);
  const tuft = (x, y, size) => {
    const blades = 3 + Math.floor(rng() * 3);
    for (let i = 0; i < blades; i += 1) {
      const bx = x + Math.round((rng() - 0.5) * size * 1.6);
      const len = Math.max(3, Math.round(size * (0.8 + rng() * 0.9)));
      const lean = Math.round((rng() - 0.5) * 3);
      for (let k = 0; k < len; k += 1) {
        put(bx + Math.round((lean * k) / len), y - k, k === 0 ? shade : grass);
      }
    }
  };
  const inLedge = (x) => BG_LEDGES.some((l) => x >= l.x0 && x <= l.x1);

  // 台阶表面：草皮碎点 + 草丛
  for (const ledge of BG_LEDGES) {
    const width = ledge.x1 - ledge.x0;
    for (let x = ledge.x0 + 3; x <= ledge.x1 - 3; x += 1) {
      if (hashInt(x, 0x9e11) < 0.34) put(x, ledge.y, grass);
    }
    const count = Math.max(2, Math.round(width / 36));
    for (let i = 0; i < count; i += 1) {
      const tx = ledge.x0 + 8 + Math.floor(rng() * (width - 16));
      tuft(tx, ledge.y, 5 + rng() * 4);
    }
  }
  // 缓坡与山脊上的零散草丛（固定种子挑点）
  for (let x = ROCK_START_X + 6; x < w - 4; x += 1) {
    if (inLedge(x)) continue;
    if (hashInt(x, 0x7c0f) > 0.035) continue;
    const top = rockSurfaceY(x);
    if (top == null) continue;
    const l = rockBaseY(x - 3);
    const r = rockBaseY(x + 3);
    if (l == null || r == null || Math.abs(r - l) > 6) continue;
    tuft(x, top, 4 + rng() * 3);
  }
  // 岩缝里的苔藓点
  for (let x = ROCK_START_X + 10; x < w - 6; x += 1) {
    if (hashInt(x, 0x3b71) > 0.045) continue;
    const top = rockSurfaceY(x);
    if (top == null || top + 5 >= h) continue;
    const y = top + 5 + Math.floor(hashInt(x, 0x4c82) * 5);
    put(x, y, grass);
    put(x + 1, y, grass);
  }
}

// 低多边形岩面：抖动网格 Voronoi，每个岩面一个受光/背光基调，边界成裂隙
const FACET_GRID = { x0: 416, y0: 322, cw: 56, ch: 38, cols: 18, rows: 6 };

function buildFacetSites() {
  const rng = mulberry32(0xfa11);
  const { x0, y0, cw, ch, cols, rows } = FACET_GRID;
  const sites = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const x = x0 + (c + 0.5) * cw + (rng() - 0.5) * cw * 0.8;
      const y = y0 + (r + 0.5) * ch + (rng() - 0.5) * ch * 0.8;
      // 大尺度明暗分布 + 每块岩面随机微调
      const tone = clamp(0.28 + 0.36 * noise2(x * 0.011, y * 0.02, 0x77a1) + (rng() - 0.5) * 0.24, 0.06, 0.94);
      sites.push({ x, y, tone });
    }
  }
  return sites;
}

function buildRockLayer(pal) {
  const { px, w, h, flush } = createLayer(ROCK_WIDTH, BG_HEIGHT);
  const light = rgbPack(hexToRgb(pal.rockLight));
  const shade = rgbPack(hexToRgb(pal.rockShade));
  const ridge = rgbPack(hexToRgb(pal.ridge));
  const grass = rgbPack(hexToRgb(pal.grass));
  const sites = buildFacetSites();
  const { x0: gx0, y0: gy0, cw, ch, cols, rows } = FACET_GRID;

  for (let x = ROCK_START_X; x < ROCK_WIDTH; x += 1) {
    const top = rockSurfaceY(x);
    if (top == null) continue;
    const xl = Math.max(ROCK_START_X, x - 5);
    const xr = Math.min(ROCK_WIDTH - 1, x + 5);
    const slope = (rockBaseY(xr) - rockBaseY(xl)) / Math.max(1, xr - xl); // >0：向右下倾（背光）
    const facing = clamp(slope * 1.8, -1, 1);
    const gc = Math.floor((x - gx0) / cw);
    for (let y = Math.max(0, top); y < h; y += 1) {
      const d = y - top;
      // 最近 / 次近岩面（3×3 邻格足够）
      const gr = Math.floor((y - gy0) / ch);
      let d1 = Infinity;
      let d2 = Infinity;
      let tone = 0.5;
      for (let rr = gr - 1; rr <= gr + 1; rr += 1) {
        if (rr < 0 || rr >= rows) continue;
        for (let cc = gc - 1; cc <= gc + 1; cc += 1) {
          if (cc < 0 || cc >= cols) continue;
          const s = sites[rr * cols + cc];
          const dx = x - s.x;
          const dy = y - s.y;
          const dist = dx * dx + dy * dy;
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
            tone = s.tone;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }
      const edge = Math.sqrt(d2) - Math.sqrt(d1);
      const fine = noise2(x * 0.09 + 3.1, y * 0.075 + 9.2, 0x0b22);
      const strata = Math.abs(noise2((x * 0.62 + y) * 0.032, (y - x * 0.45) * 0.03, 0x0d44) - 0.5);
      const rim = d < 7 ? 0.22 * (1 - d / 7) : 0; // 顶部受光
      const field = tone + facing * 0.36 + d * 0.0016 + (fine - 0.5) * 0.12 - rim;
      let c;
      if (d > 3 && edge < 1.35) {
        c = shade; // 岩面裂隙
      } else if (d > 3 && edge < 2.5 && (edge - 1.35) / 1.15 > bayer(x, y)) {
        c = shade; // 裂隙边缘抖动
      } else if (d > 8 && strata < 0.008) {
        c = shade; // 斜向层理线
      } else if (field > 0.66) {
        c = shade;
      } else if (field > 0.54) {
        c = (field - 0.54) / 0.12 > bayer(x, y) ? shade : light;
      } else {
        c = light;
      }
      if (d < 2) c = light; // 顶部受光边
      px[y * w + x] = c;
    }
  }
  paintGrass(px, w, h, { grass, shade, ridge });
  return flush();
}

// --- 图层 4：横向积云带（顶部蓬松、底部抖动淡出，横向可平铺） ---
function buildCloudLayer(spec, pal) {
  const w = BG_WIDTH;
  const h = spec.height;
  const { px, flush } = createLayer(w, h);
  const white = rgbPack(hexToRgb(pal.cloud));
  const haze = rgbPack(hexToRgb(pal.haze));
  const rng = mulberry32(spec.seed);

  // 云顶轮廓：慢波起伏 + 圆形云团上包络（x 方向环绕，保证平铺无缝）
  const top = new Float32Array(w);
  for (let x = 0; x < w; x += 1) {
    const a = (x / w) * Math.PI * 2;
    const n1 = noise2(Math.cos(a) * 1.5 + 30, Math.sin(a) * 1.5 + 30, spec.seed + 5);
    const n2 = noise2(Math.cos(a) * 3.2 + 60, Math.sin(a) * 3.2 + 60, spec.seed + 9);
    top[x] = spec.baseTop + (n1 - 0.5) * spec.undulate + (n2 - 0.5) * spec.undulate * 0.5;
  }
  const stamp = (cx, cy, r) => {
    const c0 = Math.floor(cx - r);
    const c1 = Math.ceil(cx + r);
    for (let xx = c0; xx <= c1; xx += 1) {
      const dx = xx - cx;
      const q = r * r - dx * dx;
      if (q <= 0) continue;
      const y = cy - Math.sqrt(q);
      const x = ((xx % w) + w) % w;
      if (y < top[x]) top[x] = y;
    }
  };
  // 大云团：沿水平线排布，彼此重叠成连续云带
  for (let i = 0; i < spec.big; i += 1) {
    const r = spec.bigRMin + rng() * (spec.bigRMax - spec.bigRMin);
    const cx = rng() * w;
    const cy = spec.baseTop + spec.bigDrop + r * 0.55 + (rng() - 0.5) * spec.jitter;
    stamp(cx, cy, r);
  }
  // 高云塔：少量抬高的大云团，打破水平线的呆板
  for (let i = 0; i < (spec.towers ?? 0); i += 1) {
    const r = spec.towerRMin + rng() * (spec.towerRMax - spec.towerRMin);
    const cx = rng() * w;
    const cy = spec.baseTop + spec.towerDrop + r * 0.5 + (rng() - 0.5) * 6;
    stamp(cx, cy, r);
  }
  // 小云包：堆在云顶，形成蓬松的积云轮廓
  for (let i = 0; i < spec.small; i += 1) {
    const r = spec.smallRMin + rng() * (spec.smallRMax - spec.smallRMin);
    const cx = rng() * w;
    const baseX = ((Math.round(cx) % w) + w) % w;
    const cy = top[baseX] + r * 0.72 + rng() * 4;
    stamp(cx, cy, r);
  }
  // 云带厚度随 x 缓慢变化，避免呆板
  const thick = new Float32Array(w);
  for (let x = 0; x < w; x += 1) {
    const a = (x / w) * Math.PI * 2;
    const n = noise2(Math.cos(a) * 2.2 + 90, Math.sin(a) * 2.2 + 90, spec.seed + 13);
    thick[x] = spec.thickness * (0.78 + 0.44 * n);
  }

  const wc = spec.whiteCut;
  const hc = spec.hazeCut;
  const fc = spec.fadeCut;
  const fillEdge = h - 14;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const d = y - top[x];
      if (d < 0) continue;
      let t = (1 - d / thick[x]) * spec.tone;
      if (spec.bottomFill && y >= fillEdge) {
        t = Math.max(t, 0.46 + ((y - fillEdge) / (h - fillEdge)) * 0.44);
      }
      if (t <= fc) continue;
      const b = bayer(x, y);
      let c = 0;
      if (t >= wc + 0.1) c = white;
      else if (t >= wc) c = b < (t - wc) / 0.1 ? white : haze;
      else if (t >= hc) c = haze;
      else c = b < ((t - fc) / (hc - fc)) * 0.9 ? haze : 0;
      if (c) px[y * w + x] = c;
    }
  }
  return flush();
}

// --- 逐帧绘制 ---
function drawTiled(ctx, canvas, offset, y) {
  const w = canvas.width;
  const off = ((Math.round(offset) % w) + w) % w;
  ctx.drawImage(canvas, -off, y);
  if (off > 0) ctx.drawImage(canvas, w - off, y);
}

/**
 * 创建背景实例：静态图层在此烘焙一次，之后每帧只做整数坐标 drawImage。
 * @param {{ seed?: number, parallax?: { rock?: number } }} [options]
 */
export function createBackground(options = {}) {
  const seed = (options.seed ?? BG_SEED) >>> 0;
  const parallax = { ...DEFAULT_PARALLAX, ...(options.parallax || {}) };
  const palette = BG_PALETTE;

  const skyLayer = buildSkyLayer(palette);
  const ridgeLayers = BG_RIDGES.map((layer) => ({
    parallax: layer.parallax,
    canvas: buildRidgeLayer({ ...layer, seed: (layer.seed ^ seed) >>> 0 }, palette),
  }));
  const rockLayer = buildRockLayer(palette);
  const cloudLayers = CLOUD_BANDS.map((band) => ({
    ...band,
    canvas: buildCloudLayer({ ...band, seed: (band.seed ^ seed) >>> 0 }, palette),
  }));
  const frontBand = cloudLayers.find((b) => b.id === "front");
  const backBands = cloudLayers.filter((b) => b.id !== "front");

  /** 岩石层横向视差偏移（像素，0..ROCK_EXTRA） */
  function getRockOffset(scrollX = 0) {
    const off = Math.round((Number.isFinite(scrollX) ? scrollX : 0) * parallax.rock);
    return clamp(off, 0, ROCK_EXTRA);
  }

  /**
   * 每帧绘制背景。
   * @param {CanvasRenderingContext2D} ctx 目标上下文（逻辑坐标 960×540）
   * @param {number} [time] 秒，用于云带缓慢飘动
   * @param {{ scrollX?: number }} [view] 横向滚动量（像素），驱动视差
   */
  function draw(ctx, time = 0, view = {}) {
    const t = Number.isFinite(time) ? time : 0;
    const scrollX = Number.isFinite(view.scrollX) ? view.scrollX : 0;
    ctx.save();
    ctx.imageSmoothingEnabled = false;

    ctx.drawImage(skyLayer, 0, 0);
    for (const ridge of ridgeLayers) {
      drawTiled(ctx, ridge.canvas, scrollX * ridge.parallax, 0);
    }
    for (const band of backBands) {
      drawTiled(ctx, band.canvas, t * band.speed + scrollX * band.parallax, band.y);
    }
    ctx.drawImage(rockLayer, -getRockOffset(scrollX), 0);
    drawTiled(ctx, frontBand.canvas, t * frontBand.speed + scrollX * frontBand.parallax, frontBand.y);

    ctx.restore();
  }

  /** 屏幕 x 处岩石表面的整数 y（用于把平台/角色吸附到台阶）；岩石外返回 null */
  function getSurfaceY(screenX, scrollX = 0) {
    return rockSurfaceY(Math.round(screenX) + getRockOffset(scrollX));
  }

  return {
    width: BG_WIDTH,
    height: BG_HEIGHT,
    seed,
    palette,
    parallax,
    layout: {
      ledges: BG_LEDGES.map((l) => ({ ...l })),
      ridges: BG_RIDGES.map((r) => ({ id: r.id, parallax: r.parallax })),
      clouds: CLOUD_BANDS.map((c) => ({ id: c.id, y: c.y, height: c.height, speed: c.speed, parallax: c.parallax })),
      rockWidth: ROCK_WIDTH,
    },
    getRockOffset,
    getSurfaceY,
    draw,
  };
}
