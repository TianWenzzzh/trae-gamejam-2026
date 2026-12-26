# AGENTS.md — 给 AI 队友的作业须知

你是团队「trae线下创作」的 AI 队友，正在参加 **TRAE x GameJam 2026（12.26 太原站）**，口号：*Let's make something fun!*。
本仓库是团队唯一的代码真相来源，**`main` 分支必须永远可演示**。

## 先读什么

1. `README.md` — 项目是什么、赛题与创意、当前状态
2. `docs/COLLABORATION.md` — 分支 / 提交 / PR / 模块边界（必须遵守）
3. `docs/IDEAS.md` — 选题与决策记录

## 项目速览

- 技术栈：原生 HTML5 + Canvas 2D + ES Modules，**零运行时依赖**，无构建步骤。
- 入口：`index.html` → `src/main.js`（当前是占位玩法「星光收集」，赛题确定后可整体改造或替换）。
- 本地预览：`node scripts/dev-server.mjs`，浏览器打开 <http://localhost:8080>（npm 可用时等价于 `npm run dev`）。
  不要用 `python -m http.server`：Windows 下会把 `.js` 识别成 `text/plain`，ES Modules 加载失败。
- 提交前校验（必须全绿，不依赖 npm）：

```bash
node --check src/core.js && node --check src/input.js && node --check src/main.js && node --check scripts/dev-server.mjs
node --test
```

## 工作方式（必须）

- **一次只认领一个任务**，只改任务范围内的文件；跨模块改动先在 PR 里说明。
- **小步提交**：Conventional Commits（如 `feat(game): 加入收集粒子`），一次提交只做一件事。
- **每个 PR 必须写验证证据**：改了哪些文件、跑了什么命令、结果如何（附测试输出 / 截图）。
- **不要**：提交密钥、改 CI 门禁、引入 npm 运行时依赖（除非全队同意并更新本文档）、提交大于 5MB 的二进制文件。
- **体验标准**：任何可交互元素同时支持键盘与触屏；操作必须有即时视觉 / 音效反馈；Console 零报错。

## 代码约定

- `src/core.js`：纯函数（无 DOM、无全局状态），新增或修改必须同步补 `tests/core.test.js` 用例。
- `src/input.js`：统一输入层，游戏逻辑只读 `input.axis()` / `input.pointer` / `input.consumeAction()`，不直接绑事件。
- `src/main.js`：状态机（`ready` / `playing` / `over`）+ 按帧更新 + 渲染；新增玩法优先拆成 `src/<模块>.js`。
- 资源文件放 `assets/`，小写连字符命名；面向玩家的文案用中文。

## 完成定义（DoD）

- [ ] 功能在 `main` 的演示路径上可见、可玩
- [ ] `node --check` 与 `node --test` 通过
- [ ] 键盘与触屏都验证过
- [ ] PR 描述含验证证据，CI 为绿
