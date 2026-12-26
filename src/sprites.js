/**
 * sprites.js — 像素美术模块（可整体替换）
 *
 * Trae 小人：32×32 像素网格自绘（正面显示器头 + 两侧手臂），最近邻放大 2× 绘制为 64×64。
 * 另含：山顶旗手 NPC、队友、结算「三人合影」画布。
 */
const GRID = 32;
const DEFAULT_SCALE = 2;

const C = {
  dark: "#12203a",
  frame: "#2b7a8c",
  frameHi: "#4bb7c9",
  frameLo: "#1b4f5e",
  screen: "#c9f3f5",
  screenLo: "#9fdde4",
  eye: "#10233f",
  cheek: "#ff9db5",
  hoodie: "#4b5bd6",
  hoodieHi: "#7183f5",
  hoodieLo: "#3342a6",
  pants: "#232b55",
  shoe: "#f4f7ff",
  sole: "#e0a43a",
  glove: "#ffe0b8",
  gold: "#ffd166",
  scarf: "#ff6b6b",
  skin: "#ffd9b3",
  hair: "#2b1d2e",
};

function px(g, x, y, w, h, color) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

function drawTraeBody(g, { legs = "stand", arms = "down", face = "normal" } = {}) {
  // 天线
  px(g, 15, 0, 2, 2, C.gold);
  px(g, 15, 2, 2, 2, C.frameHi);
  // 正面显示器头 20×14
  px(g, 6, 4, 20, 14, C.frameLo);
  px(g, 7, 5, 18, 12, C.frame);
  px(g, 8, 5, 16, 1, C.frameHi);
  px(g, 9, 7, 14, 8, C.screen);
  px(g, 9, 14, 14, 1, C.screenLo);
  // 表情
  if (face === "happy") {
    px(g, 11, 10, 1, 1, C.eye);
    px(g, 12, 9, 1, 1, C.eye);
    px(g, 13, 10, 1, 1, C.eye);
    px(g, 18, 10, 1, 1, C.eye);
    px(g, 19, 9, 1, 1, C.eye);
    px(g, 20, 10, 1, 1, C.eye);
    px(g, 14, 13, 4, 1, C.eye);
  } else if (face === "worried") {
    px(g, 11, 9, 3, 2, C.eye);
    px(g, 18, 9, 3, 2, C.eye);
    px(g, 15, 13, 2, 2, C.eye);
    px(g, 24, 7, 2, 3, "#7fe3ff");
  } else if (face === "blink") {
    px(g, 12, 11, 2, 1, C.eye);
    px(g, 18, 11, 2, 1, C.eye);
    px(g, 14, 13, 4, 1, C.eye);
  } else {
    px(g, 12, 9, 2, 3, C.eye);
    px(g, 18, 9, 2, 3, C.eye);
    px(g, 14, 13, 4, 1, C.eye);
  }
  // 腮红
  px(g, 10, 12, 1, 1, C.cheek);
  px(g, 21, 12, 1, 1, C.cheek);
  // 脖子
  px(g, 14, 18, 4, 2, C.dark);
  // 卫衣身体
  px(g, 10, 20, 12, 7, C.hoodie);
  px(g, 11, 20, 10, 1, C.hoodieHi);
  px(g, 15, 22, 2, 2, C.gold);
  px(g, 10, 26, 12, 1, C.hoodieLo);
  // 两侧手臂
  if (arms === "up") {
    px(g, 6, 17, 3, 6, C.hoodie);
    px(g, 6, 15, 3, 2, C.glove);
    px(g, 23, 17, 3, 6, C.hoodie);
    px(g, 23, 15, 3, 2, C.glove);
  } else if (arms === "down") {
    px(g, 7, 20, 3, 7, C.hoodie);
    px(g, 7, 27, 3, 2, C.glove);
    px(g, 22, 20, 3, 7, C.hoodie);
    px(g, 22, 27, 3, 2, C.glove);
  }
  // 腿
  if (legs === "walkA") {
    px(g, 9, 27, 4, 4, C.pants);
    px(g, 8, 30, 5, 2, C.shoe);
    px(g, 18, 27, 4, 3, C.pants);
    px(g, 18, 29, 5, 2, C.shoe);
  } else if (legs === "walkB") {
    px(g, 19, 27, 4, 4, C.pants);
    px(g, 19, 30, 5, 2, C.shoe);
    px(g, 11, 27, 4, 3, C.pants);
    px(g, 10, 29, 5, 2, C.shoe);
  } else if (legs === "tuck") {
    px(g, 11, 27, 4, 3, C.pants);
    px(g, 10, 29, 5, 2, C.shoe);
    px(g, 17, 27, 4, 3, C.pants);
    px(g, 17, 29, 5, 2, C.shoe);
  } else if (legs === "dangle") {
    px(g, 11, 27, 3, 4, C.pants);
    px(g, 10, 30, 4, 2, C.shoe);
    px(g, 18, 27, 3, 4, C.pants);
    px(g, 18, 30, 4, 2, C.shoe);
  } else if (legs === "spread") {
    px(g, 8, 27, 4, 4, C.pants);
    px(g, 7, 30, 5, 2, C.shoe);
    px(g, 20, 27, 4, 4, C.pants);
    px(g, 20, 30, 5, 2, C.shoe);
  } else {
    px(g, 11, 27, 4, 4, C.pants);
    px(g, 10, 30, 5, 2, C.shoe);
    px(g, 10, 31, 5, 1, C.sole);
    px(g, 17, 27, 4, 4, C.pants);
    px(g, 17, 30, 5, 2, C.shoe);
    px(g, 17, 31, 5, 1, C.sole);
  }
}

function drawBearer(g) {
  // 旗手 NPC：绿帽绿衣，右手举起扶旗杆
  px(g, 15, 1, 2, 3, C.gold);
  px(g, 9, 4, 14, 3, "#2f7a4a");
  px(g, 8, 7, 16, 2, "#25603a");
  px(g, 10, 8, 12, 8, C.skin);
  px(g, 10, 8, 12, 2, "#3a2a20");
  px(g, 12, 11, 2, 2, C.eye);
  px(g, 18, 11, 2, 2, C.eye);
  px(g, 14, 14, 4, 1, C.eye);
  px(g, 10, 13, 1, 1, C.cheek);
  px(g, 21, 13, 1, 1, C.cheek);
  px(g, 10, 16, 12, 8, "#3f9b5a");
  px(g, 11, 16, 10, 1, "#63c27e");
  px(g, 15, 18, 2, 2, C.gold);
  px(g, 7, 17, 3, 6, "#3f9b5a");
  px(g, 7, 23, 3, 2, C.skin);
  px(g, 22, 12, 3, 8, "#3f9b5a");
  px(g, 22, 10, 3, 2, C.skin);
  px(g, 11, 24, 4, 6, "#23406b");
  px(g, 10, 30, 5, 2, "#3a2a20");
  px(g, 17, 24, 4, 6, "#23406b");
  px(g, 17, 30, 5, 2, "#3a2a20");
}

function drawFriend(g) {
  // 队友：橙卫衣 + 红围巾，左手挥手
  px(g, 9, 2, 14, 2, "#3d2a42");
  px(g, 8, 4, 16, 6, C.hair);
  px(g, 10, 8, 12, 8, C.skin);
  px(g, 8, 8, 3, 5, C.hair);
  px(g, 21, 8, 3, 5, C.hair);
  px(g, 12, 11, 2, 2, C.eye);
  px(g, 18, 11, 2, 2, C.eye);
  px(g, 14, 13, 4, 1, C.eye);
  px(g, 10, 12, 1, 1, C.cheek);
  px(g, 21, 12, 1, 1, C.cheek);
  px(g, 9, 16, 14, 3, C.scarf);
  px(g, 19, 18, 3, 6, C.scarf);
  px(g, 10, 19, 12, 7, "#ff9f43");
  px(g, 11, 19, 10, 1, "#ffc078");
  px(g, 15, 21, 2, 2, "#fff3b0");
  px(g, 6, 13, 3, 8, "#ff9f43");
  px(g, 6, 11, 3, 2, C.skin);
  px(g, 22, 19, 3, 7, "#ff9f43");
  px(g, 22, 26, 3, 2, C.skin);
  px(g, 11, 26, 4, 4, "#3b4a8c");
  px(g, 10, 30, 5, 2, C.shoe);
  px(g, 17, 26, 4, 4, "#3b4a8c");
  px(g, 17, 30, 5, 2, C.shoe);
}

const BUILDERS = {
  idle0: (g) => drawTraeBody(g, { legs: "stand", arms: "down", face: "normal" }),
  idle1: (g) => drawTraeBody(g, { legs: "stand", arms: "down", face: "blink" }),
  walk0: (g) => drawTraeBody(g, { legs: "walkA", arms: "down", face: "normal" }),
  walk1: (g) => drawTraeBody(g, { legs: "walkB", arms: "down", face: "normal" }),
  jump: (g) => drawTraeBody(g, { legs: "tuck", arms: "up", face: "normal" }),
  hang: (g) => drawTraeBody(g, { legs: "dangle", arms: "none", face: "normal" }),
  reach: (g) => drawTraeBody(g, { legs: "stand", arms: "none", face: "normal" }),
  slip: (g) => drawTraeBody(g, { legs: "spread", arms: "up", face: "worried" }),
  win0: (g) => drawTraeBody(g, { legs: "spread", arms: "up", face: "happy" }),
  win1: (g) => drawTraeBody(g, { legs: "stand", arms: "up", face: "happy" }),
  cheer: (g) => drawTraeBody(g, { legs: "stand", arms: "up", face: "happy" }),
  bearer: drawBearer,
  friend: drawFriend,
};

const cache = new Map();

function getSprite(key) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement("canvas");
  c.width = GRID;
  c.height = GRID;
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  (BUILDERS[key] || BUILDERS.idle0)(g);
  cache.set(key, c);
  return c;
}

/** 以最近邻放大绘制一个 32×32 像素角色；x,y 为脚底中心（屏幕坐标） */
export function drawSprite(ctx, key, x, y, facing = 1, scale = DEFAULT_SCALE) {
  const img = getSprite(key);
  const size = GRID * scale;
  const dx = Math.round(x - size / 2);
  const dy = Math.round(y - size);
  if (facing < 0) {
    ctx.save();
    ctx.translate(dx + size, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(img, 0, 0, size, size);
    ctx.restore();
  } else {
    ctx.drawImage(img, dx, dy, size, size);
  }
}

/** Trae 小人（32×32 网格，最近邻放大 2× → 64×64） */
export function drawTrae(ctx, key, x, y, facing = 1) {
  drawSprite(ctx, key, x, y, facing, DEFAULT_SCALE);
}

/** 像素风伸长手臂：从肩部 (sx,sy) 到手套 (hx,hy)，taut=拉满（够不到）时变橙 */
export function drawReachArm(ctx, sx, sy, hx, hy, taut = false) {
  const dx = hx - sx;
  const dy = hy - sy;
  const len = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.round(len / 5));
  const sleeve = taut ? "#ff9f7a" : C.hoodie;
  const sleeveHi = taut ? "#ffd0b8" : C.hoodieHi;
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = Math.round(sx + dx * t);
      const y = Math.round(sy + dy * t);
      ctx.fillStyle = pass === 0 ? "#0b1026" : i % 2 === 0 ? sleeve : sleeveHi;
      const half = pass === 0 ? 4 : 3;
      ctx.fillRect(x - half, y - half, half * 2, half * 2);
    }
  }
  // 手套（像素圆）
  const gx = Math.round(hx);
  const gy = Math.round(hy);
  ctx.fillStyle = "#0b1026";
  ctx.fillRect(gx - 8, gy - 6, 16, 12);
  ctx.fillRect(gx - 6, gy - 8, 12, 16);
  ctx.fillStyle = C.gold;
  ctx.fillRect(gx - 6, gy - 4, 12, 8);
  ctx.fillRect(gx - 4, gy - 6, 8, 12);
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.fillRect(gx - 3, gy - 4, 4, 3);
}

/** 山顶旗手 NPC（32×32 → 64×64） */
export function drawFlagBearer(ctx, x, y, facing = 1) {
  drawSprite(ctx, "bearer", x, y, facing, DEFAULT_SCALE);
}

/** 结算「三人合影」：144×72 backing store，像素画（CSS 放大 2×） */
export function renderPhoto(canvas, time = 0) {
  const g = canvas.getContext("2d");
  g.imageSmoothingEnabled = false;
  const W = canvas.width;
  const H = canvas.height; // 144×72
  const bands = ["#141d4f", "#1f3380", "#3c5fc4", "#7fa2ea", "#ffc58f", "#ff9d7c"];
  const bh = Math.ceil(H / bands.length);
  bands.forEach((color, i) => px(g, 0, i * bh, W, bh, color));
  // 星星
  px(g, 10, 6, 1, 1, "#ffffff");
  px(g, 26, 12, 1, 1, "#ffffff");
  px(g, 44, 5, 1, 1, "#ffffff");
  px(g, 62, 15, 1, 1, "#ffffff");
  px(g, 84, 8, 1, 1, "#ffffff");
  px(g, 100, 14, 1, 1, "#ffffff");
  px(g, 132, 18, 1, 1, "#ffffff");
  // 太阳
  px(g, 110, 28, 18, 10, "#ffe9a8");
  px(g, 114, 24, 10, 18, "#ffe9a8");
  px(g, 112, 26, 14, 14, "#fff3c8");
  // 远山
  g.fillStyle = "#4a5a9c";
  g.beginPath();
  g.moveTo(0, 62);
  g.lineTo(20, 38);
  g.lineTo(38, 50);
  g.lineTo(60, 32);
  g.lineTo(84, 52);
  g.lineTo(106, 36);
  g.lineTo(144, 58);
  g.lineTo(144, 72);
  g.lineTo(0, 72);
  g.closePath();
  g.fill();
  px(g, 16, 38, 8, 4, "#eef6ff");
  px(g, 56, 32, 8, 4, "#eef6ff");
  px(g, 102, 36, 8, 4, "#eef6ff");
  // 山顶雪地
  px(g, 0, 60, 144, 12, "#eef6ff");
  px(g, 0, 68, 144, 4, "#b9cdf2");
  // 旗杆 + 红旗
  px(g, 112, 16, 2, 48, "#d9d2c0");
  const wave = Math.round(Math.sin(time * 4) * 1.5);
  px(g, 114, 18 + wave, 22, 4, "#ff5d5d");
  px(g, 114, 22, 20, 4, "#ff6f6f");
  px(g, 114, 26 - wave, 22, 4, "#ff5d5d");
  px(g, 114, 30, 18, 4, "#ff6f6f");
  px(g, 118, 23, 3, 3, "#ffd166");
  // 三人合影：队友 + Trae + 旗手（1× 像素）
  drawSprite(g, "friend", 34, 66, 1, 1);
  drawSprite(g, "cheer", 72, 66, 1, 1);
  drawSprite(g, "bearer", 104, 66, 1, 1);
  // 相片暗角
  g.fillStyle = "rgba(10,14,34,0.25)";
  g.fillRect(0, 70, 144, 2);
}
