# 部署与发布

团队要提交工单、查看进度、下载成果，部署[栖知中台](#部署栖知中台)就够了。要把同事的工作经验做成新的智能体，再部署[智能体装配平台](#部署智能体装配平台)。公司已有中台时，让装配平台连接现有中台即可。

两个服务可以装在同一台服务器上。中台负责执行工单，装配平台负责制作、测试和送审智能体。它们各有自己的访问地址和密钥。

## 部署栖知中台

**[GitHub · 栖知中台单机部署说明](https://github.com/frogchou/qizhi_mg/blob/main/README.md#单机部署)**　·　[已有中台的升级与备份](https://github.com/frogchou/qizhi_mg/blob/main/README.md#升级与数据)

| 部署前要准备什么 | 具体要求 |
| --- | --- |
| 服务器和账号 | 一台启用 systemd 的 Linux 服务器。GitHub 示例使用全新的 Ubuntu、Bash 和有 sudo 权限的普通账号。 |
| 安装工具 | Git、curl、Python 3、Node.js 22 最新补丁版或 24、Corepack。Corepack 会使用仓库指定的 pnpm 版本。 |
| 数据库 | 安装 Docker Engine 和支持 `up --wait` 的 Compose 插件。仓库提供 PostgreSQL 16 的启动配置。 |
| 执行工单的账号 | 将 Node.js 和 Codex CLI 装到服务账号能访问的位置。按说明创建 `middleground` 账号，用它登录 Codex，确认能访问模型服务。 |
| 管理员令牌 | 生成并保存 32 至 128 位的随机令牌，只用英文字母、数字、下划线和短横线。首次登录控制台时要用到原文。 |

要让智能体查询公司的知识库，再向知识库管理员索取 RAGFlow 地址、API 密钥和数据集 ID。只用附件测试工单时可以跳过。

按上面 GitHub 说明中的步骤创建服务账号、安装程序、生成配置，启动数据库、节点管理器和控制面。默认的本机控制台地址是 `http://127.0.0.1:3010/console/`，用管理员令牌登录。

**提交一张测试工单。** 在控制台批准「文件内容分析」和「质量管理与验收」，等两个版本都显示 `ready`。给一位同事开通个人令牌，请他上传一份测试周报，提交工单并下载整理好的报告。具体操作见 [GitHub 上的第一张工单示例](https://github.com/frogchou/qizhi_mg/blob/main/README.md#跑通第一张工单)。

## 部署智能体装配平台

**[GitHub · 智能体装配平台运行说明](https://github.com/frogchou/qizhi_agentsmaker/blob/main/README.md#运行)**　·　[中台端的接入配置](https://github.com/frogchou/qizhi_mg/blob/main/README.md#知识库与智能体装配)

先确认装配平台所在的机器能访问中台。一套中台就能同时负责试跑和正式送审。请中台管理员启用 `unified` 模式，配置集成密钥的摘要，另设一份密钥用于签发试跑回执。

| 部署前要准备什么 | 具体要求 |
| --- | --- |
| 运行环境 | Python 3.10 或更高版本、Node.js 22 或更高版本、npm。用运行装配服务的系统账号登录 Codex CLI。 |
| 连接中台 | 向中台管理员索取根地址和集成密钥，分别填入 `STUDIO_MIDDLE_URL` 和 `STUDIO_MIDDLE_KEY`。装配服务用它们查询资源、试跑和送审。 |
| 桌面连接密钥 | 单独生成 `STUDIO_API_KEY`，给栖知桌面连接装配平台使用。中台集成密钥留在服务端。 |
| 保存项目 | 准备服务账号可读写的目录。`STUDIO_DATA_DIR` 默认是项目下的 `data/`，保存项目数据库、资料和智能体包。 |
| 生成和测试 | 准备 Docker 和中台指定的离线 Node 镜像，核对两边的镜像 ID。只管理项目、导入已有包或送审时，可以跳过本机 Docker。 |

从 [qizhi_agentsmaker 仓库](https://github.com/frogchou/qizhi_agentsmaker) 下载源码，为装配服务设置上表中的环境变量。在项目目录里运行 `npm ci` 安装依赖，再用 `python server.py` 启动服务。Linux 可用 `python3`。默认地址是 `http://127.0.0.1:3020`。

**检查两条连接。** 用装配平台的桌面连接密钥访问 `/v1/assembly/health`，看到 `status` 为 `ok`，说明装配服务已经启动。保持在线，再访问 `/v1/assembly/contract`，确认能读到中台的规则和资源目录。可以直接用[这两条检查命令](studio/install.md#分别验证两条连接)。

## 在栖知桌面填写地址

| 在「设置」里打开 | 地址示例 | 填哪份凭据 |
| --- | --- | --- |
| [智能工厂 → 实时工厂](desktop/connect.md) | `http://127.0.0.1:3010` | 中台给每位同事签发的个人令牌 |
| [装配平台 → 使用独立装配平台](desktop/assembly.md) | `http://127.0.0.1:3020` | 装配平台的 `STUDIO_API_KEY` |

这两个示例适用于服务和桌面在同一台电脑上，或已将端口转发到本机的情况。`127.0.0.1` 指当前电脑。服务器在别处时，填管理员提供的对应服务地址，例如 `https://factory.example.com` 和 `https://studio.example.com`。桌面里只填根地址，去掉 `/console/`、`/v1/` 等路径。

## 发布第一个智能体

在[智能体装配](studio/index.md)里建一个项目，填入工作要求和验收标准，生成候选包。可以先用样例试跑，核对结果后送审。管理员在中台批准该版本，节点自检通过后，版本状态会变成 `ready`。再用普通用户提交一张需要这项能力的工单，在执行记录里核对实际使用的版本。具体操作见[送审并查看正式状态](studio/workflow.md#送审并查看正式状态)。
