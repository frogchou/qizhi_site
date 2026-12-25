# 发布栖知文档站

栖知文档站由 Markdown 和接口契约生成。发布后的站点只提供静态文件，搜索在浏览器里运行。阅读文档无需安装桌面端，也无需给站点配置中台 Token。

## 先在本机预览

准备 Node.js 22 或更高版本，在站点项目根目录运行下面的命令。

```bash
npm ci
npm run dev
```

打开 `http://127.0.0.1:4173/`。修改正文或样式后会自动重建，刷新页面查看。要换端口可用 `npm run dev -- --port 4190`。

## 发布到 GitHub Pages

适合公开文档。仓库内已准备 `.github/workflows/pages.yml`。第一次发布由仓库管理员决定访问范围和域名。

1. 把站点源码和锁文件推送到自己的 GitHub 仓库。忽略 `node_modules` 和 `dist`。
2. 在仓库的 **Settings → Pages → Build and deployment** 中选择 **GitHub Actions** 作为来源。
3. 在 **Actions** 里选择 **Publish documentation**，点 **Run workflow**。后续推送到 `main` 会自动检查并发布。
4. 打开部署结果中的页面地址。分别访问首页、任一深层文档、`llms.txt` 和 `openapi/gateway.json`。如果启用了自定义域名，请确认工作流取得的站点地址和正式域名一致。

项目子路径可以正常工作。网页采用相对链接，工作流会根据 Pages 返回的站点地址生成绝对的 Agent 索引链接与站点地图。详见 [GitHub Pages 工作流说明](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)。

## 更新工作台 Skill

只发布新版 Skill 时，无需重建文档站。请沿用 `vX.Y.Z` 标签，在 [qizhi_skill 的 GitHub Releases](https://github.com/frogchou/qizhi_skill/releases) 上传 `qizhi-workbench-builder-X.Y.Z.zip`。预览版也会显示。

打开 Agent 开发指南时，浏览器会查询最近 10 条公开发布记录，按发布时间选择带对应 ZIP 的最新版本。安装指令和手动下载使用同一个包。GitHub 接口不可用时，两处都会保留发布页链接。可在发布后刷新指南，展开「查看安装指令」，检查它和手动下载链接中的版本号。

## 发布到企业内网

不希望文档公开时，可把同一份产物部署到公司静态服务器。将 `SITE_URL` 换成浏览器实际访问的完整地址，包括子目录。下面使用 Bash。

```bash
npm ci
SITE_URL='https://docs.example.com/qizhi/' npm test
npm run preview
```

将 **dist 目录里的全部内容** 复制到服务器对应目录。例如把产物放在 `/srv/www/qizhi/`，在已有 HTTPS 的 Nginx 站点中添加下面的配置。

```nginx
location /qizhi/ {
    root /srv/www;
    index index.html;
    try_files $uri $uri/ =404;
}
```

确保服务器允许读取 Markdown、JSON、文本和示例源码。若需要登录，请对这些文件和搜索索引应用同样的访问规则。每次构建完整替换站点目录或切换版本目录，避免已删除的旧页面仍能被访问。

## 维护文档

- 修改 `content/` 里的 Markdown，按模块存放，在 `scripts/layout.mjs` 登记导航。每篇文档以一个一级标题开始，二级标题会自动进入页内目录和搜索索引。
- 更新接口时，同时维护 `public/openapi/` 中的契约、调用示例和版本依据。新增接口会随构建进入接口浏览器。
- 运行 `npm test`，检查断链、示例工单和接口约定。构建产物位于 `dist/`。没有配置 `SITE_URL` 时，Agent 索引使用相对链接。
- 在预览地址打开工单页，试一次搜索、复制本页和接口筛选。上线前用测试账号在目标环境做真实联调。
