# 在 Linux 安装并验证中台

安装最新版时，先核对[中台部署准备清单](../publish.md#部署栖知中台)，再按 [GitHub 上的单机部署说明](https://github.com/frogchou/qizhi_mg/blob/main/README.md#单机部署)操作。下面保留指定版本的完整示例，方便复现和排查问题。

本页按[中台 03e4330](https://github.com/frogchou/qizhi_mg/tree/03e433081c60a6f5c70428a017e86c19d4966638)的配置模板编写。命令用于**首次安装**，请在全新 Ubuntu 主机、启用 systemd、有 sudo 权限的普通账号下逐段执行。使用 Bash，等每一步成功再继续。已有部署请直接看文末的升级说明。

## 先认清地址

| 谁来连接 | 本机模板地址 | 填在哪里 |
| --- | --- | --- |
| 浏览器 | `http://127.0.0.1:3010/console/` | Web 控制台，保留末尾斜杠 |
| 栖知桌面、自己的交互式工作台 | `http://127.0.0.1:3010` | 桌面「智能工厂」或后端中台根地址，接口路径以 `/v1/` 开头 |
| 装配服务 | `http://127.0.0.1:3010` | `STUDIO_MIDDLE_URL`，访问中台 `/v1/assembly-platform/` |
| 栖知桌面的装配界面 | `http://127.0.0.1:3020` | 「设置 → 装配平台」，需另装装配服务 |
| 第三方系统 | `http://127.0.0.1:3014` | 可选 API 网关，使用 `/api/v1/orders` |

控制面同时托管网页和中台接口。节点管理器监听本机 `3001`，PostgreSQL 16 映射到本机 `5433`，都只供内部使用。`127.0.0.1` 永远指向发请求的那台机器。远程接入方法见下文。

## 准备系统账号和运行环境

准备 Git、curl、Python 3.9 或更高版本、Node.js 22 最新补丁版或 Node.js 24、Corepack、Docker Engine 和支持 `up --wait` 的 Compose 插件。将 Node 和 Codex CLI 安装在服务账号可用的系统路径。以下服务定义适配 `/usr/bin/node` 或 `/usr/local/bin/node`。

```bash
systemctl --version
git --version
curl --version
python3 --version
command -v node
node --version
corepack --version
sudo docker compose version
sudo docker info >/dev/null
```

如果尚未安装 Codex CLI，可执行 `sudo npm install -g @openai/codex`。创建专用用户和数据目录，确认服务账号能够找到工具并登录。

```bash
sudo useradd --create-home --user-group --shell /bin/bash middleground
sudo install -d -m 0700 -o middleground -g middleground \
  /home/middleground/data /home/middleground/data/workspaces \
  /home/middleground/data/runtime /home/middleground/data/runtime/instances
sudo -iu middleground bash -lc 'command -v node && codex --version'
sudo -iu middleground codex login
sudo -iu middleground codex login status
```

无图形桌面且账号支持设备码登录时，可将登录命令换成 `sudo -iu middleground codex login --device-auth`。控制面使用 `middleground` 账号。节点管理器用 root 调度 systemd，工单和自检由 `MG_NODE_WORKER_USER` 指定的普通账号执行。请确认这个账号也能使用模型服务。

## 构建并安装代码

在可写目录克隆仓库。下面固定提交，便于复现。后续服务器命令都在 `qizhi_mg` 仓库根目录运行。仓库指定 pnpm 10.26.1，启动服务需要开发依赖里的 `tsx`。

```bash
umask 022
git clone https://github.com/frogchou/qizhi_mg.git
cd qizhi_mg
git checkout --detach 03e433081c60a6f5c70428a017e86c19d4966638
corepack pnpm install --frozen-lockfile
corepack pnpm run typecheck
corepack pnpm run console:build
test -s apps/console/dist/index.html
test -f node_modules/tsx/dist/cli.mjs
```

将程序放到 systemd 模板使用的位置。安装目录已存在时，这段命令会停止。控制面需要往 `agents` 目录安装新包。

```bash
(
  set -eu
  app=/opt/qizhi-factory/current
  sudo install -d -m 0755 /opt/qizhi-factory
  sudo mkdir -m 0755 "$app"
  sudo cp -R agents apps docs infra packages scripts node_modules \
    package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig*.json "$app/"
  sudo chown middleground:middleground "$app/agents"
  sudo -u middleground test -r "$app/apps/console/dist/index.html"
  sudo -u middleground test -x "$app/node_modules/.bin/tsx"
)
```

## 初始化配置

先用密码管理器生成并保存管理员 Token，使用 32 到 128 个英文字母、数字、下划线或短横线。如果准备连接独立装配服务，再准备一份不同的随机集成密钥，留给装配服务的 `STUDIO_MIDDLE_KEY`。暂时用不到时，第三次提示直接按回车。

在交互式终端运行。脚本从仓库模板读取端口和路径，随机生成数据库密码与节点通信令牌。它只保存管理员 Token 和装配集成密钥的 SHA-256 摘要，请留好原文。

```bash
sudo install -d -m 0700 /etc/qizhi-factory
sudo python3 -I - <<'PY'
from getpass import getpass
from hashlib import sha256
from pathlib import Path
from secrets import token_hex
import os, re

os.umask(0o077)
out = Path("/etc/qizhi-factory")
names = ["control-plane.env", "node-manager.env", "postgres.env"]
if any((out / name).exists() for name in names):
    raise SystemExit("已有配置，已停止。请保留原值。")

admin = getpass("新管理员 Token ")
if not re.fullmatch(r"[a-zA-Z0-9_-]{32,128}", admin) or getpass("再次输入管理员 Token ") != admin:
    raise SystemExit("请检查 Token 格式和两次输入。")
studio = getpass("可选，装配集成密钥（留空跳过） ").strip()
if studio and (studio == admin or studio != getpass("再次输入装配集成密钥 ")):
    raise SystemExit("请使用不同于管理员 Token 的集成密钥，并确认两次输入相同。")

def digest(value):
    return sha256(value.encode("utf-8")).hexdigest()

def render(name, fields):
    data = Path("infra/env", name + ".example").read_text(encoding="utf-8")
    for field, value in fields.items():
        data, count = re.subn(r"^(?:# *)?" + field + "=.*$", field + "=" + value, data, flags=re.M)
        if count != 1:
            raise SystemExit("请核对模板字段 " + field)
    return data

db, internal = token_hex(32), token_hex(32)
settings = {
    "DATABASE_URL": f"postgresql://middleground:{db}@127.0.0.1:5433/middleground",
    "MG_ADMIN_TOKEN_HASH": digest(admin),
    "MG_NODE_INTERNAL_TOKEN": internal,
}
if studio:
    settings.update({
        "MG_ASSEMBLY_PLATFORM_ROLE": "unified",
        "MG_ASSEMBLY_PLATFORM_TOKEN_SHA256": digest(studio),
        "MG_ASSEMBLY_PLATFORM_PROMOTION_KEY": token_hex(32),
    })
control = render(names[0], settings)
node = render(names[1], {"MG_NODE_INTERNAL_TOKEN_HASH": digest(internal)})
for name, content in zip(names, [control, node, f"MG_POSTGRES_PASSWORD={db}\n"]):
    with (out / name).open("x", encoding="utf-8") as f:
        f.write(content)
print("配置已创建")
PY
```

两份服务配置的 `MG_WORKSPACE_ROOT` 和 `MG_INSTANCE_RUNTIME_ROOT` 要指向相同的实际目录。初次部署可将 `RAGFLOW_BASE_URL`、`RAGFLOW_API_KEY` 和 `RAGFLOW_DATASET_IDS` 全部留空。启用主知识库时同时填写地址、密钥，按需填写逗号分隔的数据集 ID，再给具体用户授权。

## 启动数据库和服务

```bash
sudo docker compose --env-file /etc/qizhi-factory/postgres.env \
  -f infra/compose/postgres.compose.yaml up -d --wait
sudo docker compose --env-file /etc/qizhi-factory/postgres.env \
  -f infra/compose/postgres.compose.yaml ps
```

等 `middleground-postgres` 显示 `healthy`。下面安装服务定义，先启动节点管理器，再启动控制面。网关可稍后单独启用。首次启动控制面会执行数据库迁移并扫描智能体包。

```bash
(
  set -euo pipefail
  node_bin=$(command -v node)
  case "$node_bin" in
    /usr/local/bin/node|/usr/bin/node) ;;
    *) echo "请检查 Node 的系统安装路径"; exit 1 ;;
  esac
  for unit in infra/systemd/mg-*.service; do
    dest="/etc/systemd/system/$(basename "$unit")"
    if sudo test -e "$dest"; then
      echo "已有服务定义，请核对 $dest"
      exit 1
    fi
  done
  for unit in infra/systemd/mg-*.service; do
    sed "s|^ExecStart=/usr/local/bin/node |ExecStart=$node_bin |" "$unit" \
      | sudo tee "/etc/systemd/system/$(basename "$unit")" >/dev/null
  done
  sudo systemctl daemon-reload
  sudo systemctl enable --now mg-node-manager
  sudo systemctl enable --now mg-control-plane
)
```

## 验证服务和登录

```bash
sudo systemctl is-active mg-node-manager mg-control-plane
curl -fsS --retry 20 --retry-connrefused --retry-delay 1 \
  -o /dev/null -w 'console %{http_code}\n' http://127.0.0.1:3010/console/
curl -sS -o /dev/null -w 'session %{http_code}\n' http://127.0.0.1:3010/v1/session
```

正常输出是两行 `active`、`console 200` 和 `session 401`。这里有意不带 Token，401 说明接口正在要求身份认证。接着用管理员 Token 原文验证，预期为 `session 200`。

```bash
(
  read -rs -p '管理员 Token ' token
  printf '\n'
  printf 'Authorization: Bearer %s\n' "$token" | \
    curl -sS -H @- -o /dev/null -w 'session %{http_code}\n' \
      http://127.0.0.1:3010/v1/session
)
```

若浏览器在另一台电脑上，在**那台电脑**单独开终端执行以下命令，用实际部署账号和主机替换示例。保持终端开启。

```bash
ssh -N -L 127.0.0.1:3010:127.0.0.1:3010 deploy@server.example.com
```

浏览器打开 `http://127.0.0.1:3010/console/`，输入管理员 Token。上面的隧道只转发 3010。若装配服务也部署在远端同机，可在主机名前追加 `-L 127.0.0.1:3020:127.0.0.1:3020`。

团队使用时，可通过 HTTPS 反向代理开放 `/console/` 和用到的 `/v1/` 路径，转发认证请求头，按需配置上传大小和 SSE 长连接，关闭事件流缓冲。数据库、节点和内部回调仅供服务端访问。

## 交付第一张工单

1. 在控制台「待审批智能体」核对“文件内容分析”和“质量管理与验收”的包与版本，点击「批准」。等待节点自检通过，版本变为 `ready`。
2. 在「Token 管理」点击「新建 Token」，给测试同事创建普通用户 Token，设置用途、有效期及可访问的知识库。创建时保存原文。
3. 用这个普通用户登录，点「新建任务」，附上一份只含几条测试进展的 `周报.md`，勾选「完成后由人工确认验收」，提交“请从附件整理三条进展和一件待确认事项，交付 Markdown 报告”。
4. 在执行记录里检查智能体、心跳和结果。若等待补充，按问题作答。等到待验收时，核对正文与附件，验收后下载并打开文件。走完这一步才验证了实际执行和交付。
5. 打开栖知桌面「设置 → 智能工厂 → 实时工厂」，填写中台根地址和同一普通用户 Token。点「测试工厂连接」和「保存工厂设置」，在「我的工单」中核对这张工单。要接自己的工作台，请用[控制面 API](api.md)。

## 可选，接入独立装配平台

一套中台就能接受试跑和正式送审。`unified` 指同一个控制面承担这两项职责，装配平台仍有自己的服务、项目和访问密钥。

若初始化时填写了装配集成密钥，直接从准备镜像开始。若当时跳过，请用 `sudoedit /etc/qizhi-factory/control-plane.env` 设置下面三项，去掉角色行前的注释。修改已有部署前请先备份，保留已生效的签名密钥。

| 中台控制面字段 | 填什么 |
| --- | --- |
| `MG_ASSEMBLY_PLATFORM_ROLE` | `unified` |
| `MG_ASSEMBLY_PLATFORM_TOKEN_SHA256` | 装配服务 `STUDIO_MIDDLE_KEY` 的 SHA-256 十六进制摘要，计算时不含换行 |
| `MG_ASSEMBLY_PLATFORM_PROMOTION_KEY` | 至少 32 个 UTF-8 字节的独立随机值，供中台签发和核验试跑认可回执 |

生成候选、执行固定用例和运行封存程序还需要配套的离线 Node 镜像。可在已配好 Docker 的构建账号下，从可信的本机 Node 安装生成镜像。这个脚本会导入本地标签 `middleground-assembly-node:local` 并输出完整镜像 ID。

```bash
python3 infra/assembly/build-node-image.py
docker image inspect --format '{{.Id}}' middleground-assembly-node:local
```

将输出的完整 `sha256:…` 值作为 `MG_ASSEMBLY_IMAGE` 加到 `control-plane.env` 和 `node-manager.env` 中。确认两端都能从各自使用的 Docker 服务读取**同一个镜像 ID**，使用单独的 rootless Docker 时配置对应 `MG_ASSEMBLY_DOCKER_HOST`。跨主机时把同一镜像导入装配服务所在主机。不要删除旧包依赖的镜像。

选没有在途工单的时段应用变更，按上文再次检查服务。输入装配集成密钥原文核对中台的角色。

```bash
sudo systemctl restart mg-node-manager
sudo systemctl restart mg-control-plane
(
  set -o pipefail
  read -rs -p '装配集成密钥 ' key
  printf '\n'
  printf 'Authorization: Bearer %s\n' "$key" | \
    curl -fsS --retry 20 --retry-connrefused --retry-delay 1 -H @- \
    http://127.0.0.1:3010/v1/assembly-platform/contract | \
    python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["role"], d["supportedRoles"])'
)
```

单套中台应显示 `production ['test', 'production']`。按[装配平台安装说明](../studio/install.md)配置 `STUDIO_MIDDLE_URL` 和 `STUDIO_MIDDLE_KEY`，另给桌面分配 `STUDIO_API_KEY`。最后在装配服务一侧验证 `/v1/assembly/contract`。

## 可选，启用第三方网关

网关适合交给外部系统自动下单、轮询和下载。它会启用自动应答和待验收自动接收。需要人工补充、审批的工作台应先读[直连工单接口](api.md)。

```bash
(
  set -eu
  config=/etc/qizhi-factory/api-gateway.env
  if sudo test -e "$config"; then echo "请先核对现有网关配置"; exit 1; fi
  sudo install -m 0600 infra/env/api-gateway.env.example "$config"
  sudo systemctl enable --now mg-api-gateway
  curl -fsS --retry 15 --retry-connrefused --retry-delay 1 \
    -H 'Accept: text/markdown' http://127.0.0.1:3014/info
)
```

`/info` 可匿名读取，即使控制面离线也能返回说明。还需用普通用户 Token 按[网关 API 示例](../api/gateway.md)提交一张测试工单，收到 `202` 和 `orderId` 后跟踪到结束。若中台改了地址，同步更新网关的 `MG_API_CONTROL_PLANE_URL`。

## 定位故障与升级

```bash
sudo journalctl -u mg-node-manager -u mg-control-plane -n 100 --no-pager
sudo systemctl show mg-control-plane mg-node-manager -p WorkingDirectory -p User
sudo -iu middleground codex login status
```

| 现象 | 从哪里查 |
| --- | --- |
| 控制面反复重启 | 检查数据库健康状态、连接串和内部令牌。模板指定 `MG_PORT=3010`、`MG_BIND_ADDRESS=127.0.0.1`，缺少这两项时程序回退到 `0.0.0.0:3000` |
| 接口能通，控制台 404 | 核对 `/console/` 末尾斜杠、服务工作目录及 `apps/console/dist/index.html`，构建并安装后重启控制面 |
| 页面能登录，工单却无法运行 | 看版本是否就绪、服务账号的 Codex 登录、工具依赖、节点日志和目录权限。核对 `MG_AGENT_PACKAGE_ROOT` |
| 装配服务健康，读取契约失败 | 核对中台集成密钥与摘要、角色、镜像 ID 以及两端路径。客户端的装配专用密钥仅用于连接装配服务 |

**已有部署升级前**，先确认真实工作目录、服务覆盖配置和数据路径。暂停新任务并处理在途工单。备份 PostgreSQL、`/etc/qizhi-factory/`、`/home/middleground/data/`、已登记智能体包和依赖镜像，验证副本可恢复。在新目录构建同一提交的各组件，保留已有密钥、包版本与路径。先更新节点管理器，再更新控制面和网关。控制面会自动执行数据库迁移，回退前应核对数据库兼容性。
