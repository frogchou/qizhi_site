# 让 Agent 为你搭建工作台

先让 Agent 安装[栖知工作台 Skill](https://github.com/frogchou/qizhi_skill)，再告诉它你想做什么、平时怎么做。开发和测试完成后，你会拿到**能双击运行的 Windows 程序（.exe）**和**可以继续修改的源码**。

## 第一步　安装栖知工作台 Skill

打开 Codex、Claude Code 或 WorkBuddy。点「复制安装指令」，粘贴到对话框里并发送。

```text install
请为当前用户安装栖知工作台 Skill。先检查 qizhi-workbench-builder 是否已安装。如果没有，请从下面的地址下载，并按你支持的方式安装完整的 qizhi-workbench-builder 文件夹。
https://github.com/frogchou/qizhi_skill/releases/download/v0.1.1/qizhi-workbench-builder-0.1.1.zip
检查 SKILL.md、scripts 和 assets 是否齐全，确认你能使用这个 Skill。需要我手动导入时，告诉我具体怎么操作。这一步只安装和检查，等我发来工作需求后再开始开发。
```

Agent 确认 `qizhi-workbench-builder` 已安装并可用后，继续第二步。

如果需要手动安装，[下载 Skill 压缩包（v0.1.1 预览版）](https://github.com/frogchou/qizhi_skill/releases/download/v0.1.1/qizhi-workbench-builder-0.1.1.zip)，按[安装说明](https://github.com/frogchou/qizhi_skill/blob/main/README.md#手动安装-skill)导入，再让 Agent 检查一次。

## 第二步　说明需求和工作流程

在下面写下你希望工作台帮你完成的事。按平时的顺序写清楚**收到什么材料、先做什么、接着核对什么、哪一步要你确认、最后交付什么**。也可以选一个岗位，改成自己的做法。

```text workbench
请使用已安装的 qizhi-workbench-builder，读取 SKILL.md，按我的需求开发一个 Windows 工作台。
根据我的描述整理工作流程，告诉我打开工作台先看到什么、每一步能做什么、最后得到什么。影响界面、数据来源或操作权限的信息有缺失时，一次问一个问题，已经说清的就跳过。如果我还没提供需求，先问我想完成什么工作。
弄清需求后，检查构建环境，按我的工作顺序开发，复用栖知中台的工单、知识库和已有智能体。需要我确认的操作保留给我。先用演示数据测试，不操作真实业务，不在对话里索取令牌。
把需求和使用方法写入 WORKBENCH.md。构建 Windows EXE 并完成启动自检。验证通过后，给我能直接打开的 EXE 路径和源码目录，说明测试结果和还需接入的数据。如果未能生成可用程序，请说明原因和下一步处理方法。
```

点「复制开发指令」，你写的内容会一起复制。把指令粘贴到**能使用这个 Skill 的 Agent 对话框**里并发送。Agent 会根据你填写的内容整理流程，问清缺少的信息，然后开发和测试工作台。

**开发完成后，你会收到程序和源码的路径。**

- **工作台程序**　打开 `release` 文件夹里的 `.exe` 文件，就能使用工作台。
- **源码文件夹**　里面有程序代码和记录需求的 `WORKBENCH.md`。请保留整个文件夹，以后可以让 Agent 在原项目里继续修改。

## 第三步　试用工作台

双击 `.exe` 文件，右上角会显示「演示环境」。这时不用登录中台，关掉 Agent 也能独立运行。

按你在第二步写的流程做一次。检查首页有没有列出你最先要处理的事、需要你确认的地方有没有停下来、最后得到的文件或清单是否符合要求。遇到不顺手的地方，告诉 Agent 要改哪一步，让它在原项目里修改、重新测试并交付新版程序。

栖知中台让团队共用工单、知识库和智能体。每个人可以按自己的工作习惯安排首页。运维人员可以直接补日志，研发负责人可以对照需求验收交付文件，**财务人员可以先看账单和收款记录中金额不一致的条目**。

[![运维值班台的工单列表和日志输入框](../../skill-operations.png) **运维值班台**　选工单，补日志](../../skill-operations.png)
[![研发交付台的三列看板](../../skill-development.png) **研发交付台**　按阶段看进度](../../skill-development.png)

## 连接公司中台（可选）

1. 向管理员领取中台的 HTTPS 根地址和本人的普通用户令牌。
2. 在工作台右上角点齿轮，输入这两项，点「连接中台」。令牌只填在工作台里，不要发给 Agent。
3. 右上角显示「企业环境」后，核对自己能看到的工单和知识库。此时提交、补充、停止和验收工单都会影响真实业务。

当前预览版只在本次使用期间保留登录信息。关闭后再打开，程序会回到「演示环境」。

## 电脑需要准备什么

- **开发工作台的电脑**需要 Windows、Node.js 24、pnpm 11.7、Rust、MSVC C++ 构建工具和 WebView2。Agent 会在开发前检查这些工具。
- **运行工作台的电脑**只需兼容的 Windows 和 WebView2。拿到程序就能打开，无需安装编程助手或开发工具。

[查看 Skill 使用说明](https://github.com/frogchou/qizhi_skill#readme) · [工作台接口接入](integration.md) · [体验网页版运维看板](workbench.md)
