# 栖知文档

[在线阅读](https://frogchou.github.io/qizhi_site/) · [API 参考](https://frogchou.github.io/qizhi_site/api/) · [Agent 文档索引](https://frogchou.github.io/qizhi_site/llms.txt)

Node.js 22+。文档基线见 [版本与源码依据](content/versions.md)。

```bash
npm ci
npm run dev
```

在 http://127.0.0.1:4173/ 预览。开发模式监听 content、public、scripts 的修改，保存后刷新。运行 `npm test` 构建并执行断链、协议和示例检查。正式发布设置 `SITE_URL` 为含子路径的站点 URL，输出到 dist。仓库内含 [GitHub Pages 工作流](.github/workflows/pages.yml)，详见 [发布文档站](PUBLISHING.md)。

## 文档入口

- [部署栖知中台和智能体装配平台](content/publish.md)

- [第一次使用](content/quickstart.md) · [设计理念](content/philosophy.md)
- [让 Agent 开发工作台](content/developer/index.md) · [API 参考](content/api/index.md)
- [运维值班看板](content/developer/workbench.md)在文档中直接演示。`npm run build` 后运行 `node dist/examples/ops.mjs`，访问 http://127.0.0.1:4181/ 。源码在 `scripts/ops/`。
- [周会待办](content/developer/meeting.md)可直接运行 `node public/examples/workbench.mjs`。本机打开 http://127.0.0.1:4180/ ，默认使用固定数据。
- 构建时生成 llms.txt、llms-full.txt、search.json 和每页的原文。传入 SITE_URL 还会生成 robots.txt、sitemap.xml。
- 与装配平台源码同步时，可运行 `python scripts/check-studio.py ../qizhi_agentsmaker` 核对路由与契约。该步骤使用 Python 3.10+。

正文使用标准 Markdown，链接指向相邻的 .md 文件。链接到静态资源时按输出目录组织，例如 content/api/index.md 引用 ../../openapi/gateway.json。站内链接和代码块由构建器处理。图标来自 Lucide，许可随站点输出。
