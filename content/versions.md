# 版本与源码依据

本站按 **2026 年 12 月 22 日**核对的三份 GitHub 主分支源码整理。每个链接都固定到具体提交，便于出问题时回看当时的实现。

| 项目 | 本次核对的版本 | 核对入口 |
| --- | --- | --- |
| 栖知桌面 | [0.1.52 · c4ddf67](https://github.com/frogchou/qizhi/tree/c4ddf6764d8491e619ed00284018d2d29cc543df) | [桌面交互和设置](https://github.com/frogchou/qizhi/tree/c4ddf6764d8491e619ed00284018d2d29cc543df/apps/desktop/src/features) · [本地命令](https://github.com/frogchou/qizhi/tree/c4ddf6764d8491e619ed00284018d2d29cc543df/apps/desktop/src-tauri/src) |
| 栖知中台 | [03e4330](https://github.com/frogchou/qizhi_mg/tree/03e433081c60a6f5c70428a017e86c19d4966638) | [控制面](https://github.com/frogchou/qizhi_mg/tree/03e433081c60a6f5c70428a017e86c19d4966638/apps/control-plane/src) · [网关实现](https://github.com/frogchou/qizhi_mg/blob/03e433081c60a6f5c70428a017e86c19d4966638/apps/api-gateway/src/server.ts) · [工单用例](https://github.com/frogchou/qizhi_mg/blob/03e433081c60a6f5c70428a017e86c19d4966638/tests/control-plane/api-orders.e2e-spec.ts) |
| 智能体装配平台 | [1a7d40d](https://github.com/frogchou/qizhi_agentsmaker/tree/1a7d40df1b8bb07a625b8d29d607599feefc9db0) | [HTTP 路由](https://github.com/frogchou/qizhi_agentsmaker/blob/1a7d40df1b8bb07a625b8d29d607599feefc9db0/server.py) · [工作流](https://github.com/frogchou/qizhi_agentsmaker/blob/1a7d40df1b8bb07a625b8d29d607599feefc9db0/studio.py) |

## 工作台开发套件

[Agent 开发指南](developer/index.md)从 [GitHub 发布页](https://github.com/frogchou/qizhi_skill/releases)获取最近发布的 Skill 安装包，包含预览版。要更新电脑上的 Skill，可以把第一步的「安装指令」再发给 Agent。已有工作台如需使用新版功能，请让 Agent 在原源码目录中[升级并重新编译](https://github.com/frogchou/qizhi_skill#升级已有工作台)。

指南中的运维和研发截图来自 [2026 年 12 月 24 日核对的演示模板](https://github.com/frogchou/qizhi_skill/tree/6dd85455bb32a13d5c238cf832a6f825865d3c2e)。

## 已有部署怎样核对

桌面端先看安装版本，再检查菜单是否因设置隐藏。工单网关可以免登录读取 `GET /api/v1/info` 的接口目录。装配服务对接中台时，使用服务端配置的集成身份获取中台契约。不要把集成密钥交给普通用户。

旧版服务的响应可能少字段。遇到未知状态时保留工单号和响应中的错误描述，暂停自动动作，核对当前安装版本与这页的差异。升级前先在测试环境验证提交、补充、验收和下载。

## 增加模块时

每个新模块要回答五件事。谁会用它，准备什么，第一步做什么，怎样确认成功，遇到失败如何继续。若提供接口，随文发布请求与响应样例、认证要求、错误、版本和验证方式。文档站的发布步骤见[维护者发布说明](https://github.com/frogchou/qizhi_site/blob/main/PUBLISHING.md)。
