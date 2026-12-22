# 安装与连接装配平台

安装最新版时，先核对[装配平台部署准备清单](../publish.md#部署智能体装配平台)，再按 [GitHub 上的运行说明](https://github.com/frogchou/qizhi_agentsmaker/blob/main/README.md#运行)操作。本页用一套中台演示怎样填写配置和检查连接。

装配平台有两条连接。第一条从桌面或你的工作台到装配服务，第二条由装配服务去找中台，查询企业资源、试跑和送审。先测第一条，再测第二条，出错时更容易定位。

| 发起方 | 要填的根地址 | 使用的凭据 |
| --- | --- | --- |
| 栖知桌面或工作台后端 | 装配服务，例如 `http://127.0.0.1:3020` | `STUDIO_API_KEY` |
| 装配服务 | 中台控制面，例如 `http://127.0.0.1:3010` | `STUDIO_MIDDLE_KEY` |

上表以服务在同一台机器为例。跨机时，`127.0.0.1` 指向发请求的机器自身。请改用所在机器能访问的 HTTPS 服务地址。两个配置都填根地址，客户端各自追加接口前缀。

## 准备运行环境

1. 准备 Python 3.10 或更高版本、Node.js 22 或更高版本，以及 npm。在运行装配服务的系统账号下安装并登录 Codex CLI。使用 `node --version`、`python3 --version`、`codex --version` 确认账号能找到相应命令。
2. 从 [装配平台源码仓库](https://github.com/frogchou/qizhi_agentsmaker) 取得项目，进入项目根目录。下方的 `npm ci` 会按锁文件安装依赖。
3. 对话可以先运行。要生成候选和跑固定用例，还需配置 Docker，并准备与目标中台构建规则匹配的离线 Node 镜像。管理项目、导入封存包和送审可以先单独验证。

以下命令面向 Bash。Windows 可在已配置对应环境变量的终端使用 `python server.py` 启动。

## 连接一套中台

请管理员准备两个互相独立的随机密钥。一个给客户端访问装配服务，另一个给装配服务访问中台。中台控制面设置 `MG_ASSEMBLY_PLATFORM_ROLE=unified`，将集成密钥的 SHA-256 十六进制摘要写入 `MG_ASSEMBLY_PLATFORM_TOKEN_SHA256`。中台另用至少 32 个 UTF-8 字节的随机值配置 `MG_ASSEMBLY_PLATFORM_PROMOTION_KEY`，供试跑认可回执签名和核验。这份签名密钥只交由中台保管。

在装配服务主机的项目根目录执行以下命令。输入的两项密钥分别对应上表两行。

```bash
npm ci
export STUDIO_MIDDLE_URL=http://127.0.0.1:3010
read -rs -p '装配平台专用密钥 ' STUDIO_API_KEY
printf '\n'
read -rs -p '中台集成密钥 ' STUDIO_MIDDLE_KEY
printf '\n'
export STUDIO_API_KEY STUDIO_MIDDLE_KEY
export STUDIO_DATA_DIR="$PWD/data"
python3 server.py
```

长期运行时把这些变量交给服务管理器。使用专用账号，限制配置与数据目录的访问。给浏览器开发工作台时，密钥由自己的后端保存，网页向后端发请求。

## 分别验证两条连接

另开终端，为验证客户端提供同一个装配平台专用密钥。示例需要 `curl` 和 `jq`。

```bash
export STUDIO_URL=http://127.0.0.1:3020
read -rs -p '装配平台专用密钥 ' STUDIO_API_KEY
printf '\n'
export STUDIO_API_KEY
curl -fsS -H "Authorization: Bearer $STUDIO_API_KEY" \
  "$STUDIO_URL/v1/assembly/health"
curl -fsS -H "Authorization: Bearer $STUDIO_API_KEY" \
  "$STUDIO_URL/v1/assembly/contract" | \
  jq '{apiVersion,role,supportedRoles,build:.agentRules.build,catalog:.options.resourceCatalogStatus}'
```

- 第一条应返回 `{"status":"ok","service":"qizhi-assembly-platform","apiVersion":1}`。此请求只检查装配服务和访问密钥。
- 第二条在在线模式下会读取中台规则。单套中台可返回 `role: "production"` 和 `supportedRoles: ["test","production"]`。角色列表能同时包含试跑、正式两个用途。检查 `catalog` 的 `test`、`production` 和各自的 `unavailableCategories`。
- 如果要生成候选，核对 `build.image`。若构建镜像在另一台机器，请从管理员处取得对应离线包，使用 `docker image load -i assembly-node.tar` 导入。运行 `docker image inspect --format '{{.Id}}' "$IMAGE_TAG"` 查看管理员提供的镜像标签对应的镜像 ID，核对中台声明。

在桌面「设置 → 装配平台」勾选「使用独立装配平台」，输入装配服务根地址和专用密钥，点「测试装配连接」，再点「保存装配设置」。接下来可以[创建第一个智能体](index.md)。

## 其他部署选项

| 配置 | 作用 |
| --- | --- |
| `STUDIO_BIND`、`STUDIO_PORT` | 默认监听 `127.0.0.1:3020`。命令行 `--host` 和 `--port` 优先。如需跨机访问，推荐用 HTTPS 反向代理，允许上传请求体及流式下载。 |
| `STUDIO_DATA_DIR` | 默认在项目下的 `data/`，包含 `studio.sqlite`、项目资料和候选包。一个目录同时只运行一个服务实例。 |
| `STUDIO_TEST_URL`、`STUDIO_TEST_KEY` | 分开部署时用于读取试跑规则和提交试跑。 |
| `STUDIO_PRODUCTION_URL`、`STUDIO_PRODUCTION_KEY` | 分开部署时用于送审及状态查询。两台中台需按各自角色配置，使用配套的回执签名密钥。 |
| `STUDIO_OFFLINE_AUTHORING` | 设为 `1` 时复用同一组连接上一次在线取得的规则和目录。首次请先在线验证。此选项仅覆盖目录和规则读取，试跑与送审仍需在线，装配助手仍需可用的模型连接。 |
| `MG_ASSEMBLY_IMAGE_PYTHON`、`MG_ASSEMBLY_KAI_FONT` | 涉及 PNG 排版的本地用例可指定装有 Pillow 的 Python 和楷体字体路径。 |

**单套配置优先。** 只要 `STUDIO_MIDDLE_URL` 或 `STUDIO_MIDDLE_KEY` 任一非空，服务就会对两个角色采用这组变量。分开部署时请一起清空这两个变量，避免只配了单套地址却意外忽略分开的密钥。

## 排查与备份

| 看到的现象 | 下一步 |
| --- | --- |
| 启动报告缺少密钥 | 检查运行服务的进程能否读到 `STUDIO_API_KEY`。 |
| 健康检查成功，读取规则报 401、403、409 或 503 | 核对中台集成密钥和中台端的摘要、角色及地址。若开启离线装配，确认本组连接已有在线快照。 |
| 对话成功，生成失败 | 打开「生成进度」，先看最后一条阶段消息。检查构建镜像、Docker 和所选资源版本。资源已变化时，重新核对草稿再生成。 |
| 重启后作业失败 | 启动时旧的排队或运行中作业会被标记为中断。刷新详情核对已保存内容，确认后以新请求编号继续。 |

备份时先停止服务，完整保存 `STUDIO_DATA_DIR`，同时按企业的密钥保管方式保存服务配置。恢复后核对项目版本、资料清单和候选摘要。只备份 SQLite 文件会漏掉候选及资料原件。

在独立检出里可以运行下列验证。最后一条用于已有的候选，把两个变量替换为真实项目标识和完整包摘要。

```bash
python3 -m unittest discover -s tests -p 'test_*.py'
npm run typecheck
npm test
python3 local_check.py "$AGENT_ID" "$PACKAGE_DIGEST"
```
