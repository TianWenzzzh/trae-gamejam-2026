# TRAE x GameJam 2026 · trae线下创作

> **Let's make something fun!**

[![Deploy](https://github.com/TianWenzzzh/trae-gamejam-2026/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/TianWenzzzh/trae-gamejam-2026/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**在线试玩**：<https://tianwenzzzh.github.io/trae-gamejam-2026/>（`main` 推送后由 GitHub Pages 自动部署）

---

## 这是什么

TRAE x GameJam 2026（12.26 · 太原站）现场组队作品仓库，团队 **「trae线下创作」**。

当前状态：**《搭把手 · 一起上山》可玩版本已上线，`main` 随时可演示**。

## 赛题与创意

| 项 | 内容 |
| --- | --- |
| 游戏名 | 《搭把手 · 一起上山》 |
| 赛题 | TRAE x GameJam 2026（12.26 太原站）现场命题 |
| 一句话创意 | 一个人只有腿，一个人只有手：两人配合跳起、抓握，把彼此拉上山。 |
| 两人分工 | **P1 · 键盘控腿**：只负责跑动与起跳；**P2 · 鼠标控手**：瞄准岩点，亮圈时点击抓握并把身体拉上去。 |
| 操作方式 | P1：`←` / `→`（或 `A` / `D`）移动，`空格` / `↑` / `W` 跳跃；P2：移动鼠标瞄准岩点，岩点亮金圈时点击左键抓握。通用：`空格` / `回车` / 点击按钮开始，`R` 重开，`M` 静音；触屏可用屏幕下方 ◀ / 右 / 跳 按钮。 |
| 核心玩法循环 | 跳起 → 岩点亮圈 → 点击抓住 → 把身体拉上去；抓空只计失误，掉出平台才滑回最近检查点并 +3 秒。 |
| 演示记忆点（评委 1 分钟内记住什么） | 双人合体：P1 跳得矮够不到高台，P2 臂长有限够不到远处，只有「搭把手」才能一起登顶。 |
| 技术栈 | 原生 HTML5 Canvas 2D + ES Modules，零运行时依赖、无构建步骤。 |
| 在线试玩 | <https://tianwenzzzh.github.io/trae-gamejam-2026/> |
| 明确不做的范围 | 不做单人模式、联机后端与账号存档；最佳成绩仅存本地 `localStorage`。 |

选题方法与打分表见 [docs/IDEAS.md](docs/IDEAS.md)。

## 团队

| 成员 | 角色 | 负责范围 |
| --- | --- | --- |
| 早板吃先（所有者） | 队长 · 产品 / 整合 / 路演 | 选题拍板、集成、对外演示 |
| Weihua-Duan | 队员 | 待分工（赛题确认后更新） |
| 团队助理 · Super Agent | AI 管家 | 拆任务、汇总进度、维护进展 |
| AI 队友（AgentTeam） | AI 开发 | 按模块认领，详见 [AGENTS.md](AGENTS.md) |

## 赛程（12.26）

| 时间 | 环节 | 我们的动作 |
| --- | --- | --- |
| 13:00–13:20 | 签到与暖场 | 已到场，仓库初始化完成 |
| 13:20–13:30 | Fellow 致辞 | 记录可用资源与彩蛋 |
| 13:30–13:50 | TRAE 主题分享 | 收集可用的工具与灵感 |
| 13:50–14:00 | 赛题确认 | 10 分钟脑暴 → 定题 → 写入 README |
| 14:00–14:10 | 自由组队 | AgentTeam 创建 Agent、按模块认领 |
| 14:10–16:20 | 限时开发 | 按里程碑推进，`main` 随时可演示 |
| 16:20–16:40 | 合影与茶歇 | 冻结 `main`，准备路演 |
| 16:40–17:40 | 路演与评审 | 演示链接 + 核心玩法 1 分钟上手 |
| 17:40–18:00 | 年终颁奖 | 期待好消息 |

地点：太原市龙城大街桔子水晶酒店 · 活动标签：科技数码 / 手工工坊

## 快速开始

零依赖、零构建，原生 HTML5 + Canvas 2D + ES Modules（本地需要 Node.js ≥ 20）：

```bash
node scripts/dev-server.mjs        # 启动本地预览，默认 http://localhost:8080
node scripts/dev-server.mjs 9000   # 也可以指定端口

# 浏览器打开 http://localhost:8080
```

> 注意：Windows 下不要用 `python -m http.server`，它会把 `.js` 当成 `text/plain`，浏览器会拒绝加载 ES Modules。
> 仓库自带的 `scripts/dev-server.mjs` 已配置正确的 MIME 类型，零依赖。

校验（不依赖 npm）：

```bash
node --check src/core.js && node --check src/input.js && node --check src/main.js && node --check scripts/dev-server.mjs
node --test        # 运行 tests/ 下的单元测试
```

> 如果本机 npm 可用，以上命令也封装成了等价的 `npm run dev` / `npm run check` / `npm test`。

## 目录结构

```text
.
├── index.html                    # 入口页面（Canvas + HUD + 开始/结算遮罩）
├── src/
│   ├── main.js                   # 主循环、状态机、渲染（占位玩法在这里起步）
│   ├── core.js                   # 纯函数工具（可单测）
│   ├── input.js                  # 统一输入层：键盘 + 鼠标/触屏
│   └── style.css                 # 页面样式
├── tests/core.test.js            # 单元测试（node --test）
├── scripts/dev-server.mjs        # 零依赖本地静态服务器（正确的 MIME 类型）
├── assets/                       # 图片 / 音效等静态资源
├── docs/
│   ├── COLLABORATION.md          # 协作规范：分支、提交、PR、Agent 分工
│   └── IDEAS.md                  # 创意池与赛题拆解模板
├── AGENTS.md                     # 给 AI 队友的作业须知
├── .trae/rules/project_rules.md  # TRAE 项目规则（Agent 自动读取）
├── .github/
│   ├── PULL_REQUEST_TEMPLATE.md
│   ├── ISSUE_TEMPLATE/task.md
│   └── workflows/pages.yml       # CI（语法检查 + 单测）+ 自动部署 GitHub Pages
├── package.json
├── LICENSE
└── README.md
```

## 协作方式（摘要）

- **`main` 永远可演示**：小步提交、短分支、小 PR，CI 绿了再合并。
- **分支命名**：`feat/<模块>-<简述>`、`fix/<简述>`、`docs/<简述>`、`art/<简述>`。
- **提交规范**：Conventional Commits，例如 `feat(game): 收集星星加分并触发粒子特效`。
- **Agent 分工**：一个 Agent 只改自己认领的模块；改完必须自测，并在 PR 里附验证证据。
- 完整规范见 [docs/COLLABORATION.md](docs/COLLABORATION.md)；AI 队友请先读 [AGENTS.md](AGENTS.md)。

## License

[MIT](LICENSE) © 2026 trae线下创作
