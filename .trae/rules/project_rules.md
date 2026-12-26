# 项目规则 · trae-gamejam-2026

- 这是 TRAE x GameJam 2026 现场组队作品（团队：trae线下创作）。时间盒紧：**先跑通，再打磨；`main` 永远可演示**。
- 技术栈固定为原生 HTML5 + Canvas + ES Modules，零依赖、无构建步骤；不要引入框架或 npm 运行时依赖。
- 提交前必须通过：`node --check src/core.js && node --check src/input.js && node --check src/main.js` 与 `node --test`。
- 提交信息使用 Conventional Commits（如 `feat(game): 加入收集粒子`）。
- 只改自己认领模块的文件；改动 `src/core.js` 必须同步补 `tests/core.test.js`。
- 交互必须同时支持键盘与触屏；新玩法必须有即时反馈；Console 不允许报错。
- 详细规范见 `AGENTS.md` 与 `docs/COLLABORATION.md`。
