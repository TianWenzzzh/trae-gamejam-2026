/**
 * level.js — 「搭把手 · 一起上山」关卡数据（纯数据，无 DOM，可被 node --test 直接校验）
 *
 * 山体 960×2400 竖向卷轴，三段：
 *   第一段 CP0 y=2300 → CP1 y=1660（3 处必须抓握的高崖）
 *   第二段 CP1 y=1660 → CP2 y=1104（3 处必须抓握的高崖）
 *   第三段 CP2 y=1104 → 山顶 y=500（3 处必须抓握的高崖）
 * 跳高 64px，够不到任何高崖（rise 152–168）；小台阶 rise 48–52 可以跳上去。
 */
export const WORLD_W = 960;
export const WORLD_H = 2400;
export const LEDGE_H = 32;
export const PLAYER_HALF_W = 14;
export const PLAYER_HEIGHT = 46;
export const SHOULDER_Y = 38;

export const START = { x: 140, y: 2300 };

export const PLATFORMS = [
  // 第一段 · 山脚 → CP1
  { id: "p0", x: 60, y: 2300, w: 280, h: 100, tone: "ground" },
  { id: "p1", x: 400, y: 2252, w: 120, h: LEDGE_H, tone: "ledge" },
  { id: "p2", x: 640, y: 2092, w: 200, h: LEDGE_H, tone: "ledge" },
  { id: "p3", x: 380, y: 1924, w: 200, h: LEDGE_H, tone: "ledge" },
  { id: "p4", x: 640, y: 1756, w: 200, h: LEDGE_H, tone: "ledge" },
  { id: "p5", x: 520, y: 1708, w: 100, h: LEDGE_H, tone: "ledge" },
  { id: "p6", x: 300, y: 1660, w: 180, h: LEDGE_H, tone: "ledge" },
  // 第二段 · CP1 → CP2
  { id: "q1", x: 60, y: 1612, w: 180, h: LEDGE_H, tone: "ledge" },
  { id: "q2", x: 320, y: 1460, w: 180, h: LEDGE_H, tone: "ledge" },
  { id: "q3", x: 60, y: 1308, w: 160, h: LEDGE_H, tone: "ledge" },
  { id: "q4", x: 280, y: 1260, w: 120, h: LEDGE_H, tone: "ledge" },
  { id: "q5", x: 500, y: 1104, w: 200, h: LEDGE_H, tone: "snow" },
  // 第三段 · CP2 → 山顶
  { id: "r1", x: 760, y: 1056, w: 120, h: LEDGE_H, tone: "snow" },
  { id: "r2", x: 520, y: 888, w: 180, h: LEDGE_H, tone: "snow" },
  { id: "r3", x: 760, y: 720, w: 160, h: LEDGE_H, tone: "snow" },
  { id: "r4", x: 480, y: 552, w: 200, h: LEDGE_H, tone: "snow" },
  { id: "r5", x: 180, y: 500, w: 240, h: 80, tone: "summit" },
];

// 必须抓握的岩点：贴在目标高崖朝向来源平台的一侧崖面上（y = 崖顶 + 16）
export const HOLDS = [
  { id: "h1", from: "p1", ledge: "p2", x: 634, y: 2108, hue: 22, landing: { x: 676, y: 2092 } },
  { id: "h2", from: "p2", ledge: "p3", x: 586, y: 1940, hue: 168, landing: { x: 544, y: 1924 } },
  { id: "h3", from: "p3", ledge: "p4", x: 634, y: 1772, hue: 46, landing: { x: 676, y: 1756 } },
  { id: "h4", from: "q1", ledge: "q2", x: 314, y: 1476, hue: 196, landing: { x: 356, y: 1460 } },
  { id: "h5", from: "q2", ledge: "q3", x: 226, y: 1324, hue: 330, landing: { x: 184, y: 1308 } },
  { id: "h6", from: "q4", ledge: "q5", x: 494, y: 1120, hue: 22, landing: { x: 536, y: 1104 } },
  { id: "h7", from: "r1", ledge: "r2", x: 706, y: 904, hue: 168, landing: { x: 664, y: 888 } },
  { id: "h8", from: "r2", ledge: "r3", x: 754, y: 736, hue: 46, landing: { x: 796, y: 720 } },
  { id: "h9", from: "r3", ledge: "r4", x: 686, y: 568, hue: 280, landing: { x: 644, y: 552 } },
];

export const CHECKPOINTS = [
  { id: "cp0", label: "山脚", x: 140, y: 2300, r: 90, respawn: { x: 140, y: 2300 }, holdIndex: 0 },
  { id: "cp1", label: "第一段", x: 430, y: 1660, r: 70, respawn: { x: 430, y: 1660 }, holdIndex: 3 },
  { id: "cp2", label: "第二段", x: 600, y: 1104, r: 70, respawn: { x: 600, y: 1104 }, holdIndex: 6 },
];

export const FINISH = { x: 300, y: 500, r: 110 };

// 8 枚可收集勋章（靠近或抓握时收集）：每枚 +100 分
export const MEDALS = [
  { id: "m1", x: 460, y: 2208 },
  { id: "m2", x: 590, y: 1955 },
  { id: "m3", x: 638, y: 1787 },
  { id: "m4", x: 150, y: 1568 },
  { id: "m5", x: 230, y: 1339 },
  { id: "m6", x: 820, y: 1012 },
  { id: "m7", x: 758, y: 751 },
  { id: "m8", x: 360, y: 470 },
];

// 技能包：第一章终点（CP1）二段跳；第二章终点（CP2）长臂（需站稳 0.3s）；第三章（R3 落点）缓降
export const PACKS = [
  { id: "dj", skill: "doubleJump", x: 370, y: 1622, requiresStill: 0 },
  { id: "la", skill: "longArm", x: 670, y: 1066, requiresStill: 0.3 },
  { id: "sf", skill: "slowFall", x: 796, y: 682, requiresStill: 0 },
];

// 推荐路线：每个相邻平台要么可跳（台阶），要么必须抓握（高崖）
export const ROUTE = [
  "p0",
  "p1",
  "p2",
  "p3",
  "p4",
  "p5",
  "p6",
  "q1",
  "q2",
  "q3",
  "q4",
  "q5",
  "r1",
  "r2",
  "r3",
  "r4",
  "r5",
];

export function platformById(id) {
  return PLATFORMS.find((p) => p.id === id) || null;
}
