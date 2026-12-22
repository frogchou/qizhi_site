# 工单 API

想做一个带有「等我回答」和「等我验收」两个入口的工作台，可以直连中台控制面。先校验身份、提交目标、保存工单号，再按状态处理问题或验收、展示本轮交付。只需自动接单和取结果的第三方系统可用[工单网关](../api/gateway.md)。

[下载中台核心接口 OpenAPI 3.1](../../openapi/factory.json) · [浏览接口](../api/explorer.md) · [定时任务](schedules.md)

下文使用控制面 `/v1` 接口。`BASE` 是中台根地址，末尾不带 `/console/` 或斜杠。命令适用于 Bash、curl 和 jq，按同一个终端会话编排。响应示例保留工作台需要的字段，编号为示意值。

## 1. 登录身份与发现能力

将每位用户和自己的 Token 绑定，应用后端按当前登录人调用。不在公开网页、构建产物或 URL 中嵌入长期令牌。桌面本机和线上服务的根地址可能不同。

```bash
BASE=http://127.0.0.1:3010
read -rsp "中台个人 Token " TOKEN
echo
mg() {
  curl --fail-with-body --silent --show-error \
    -H "Authorization: Bearer $TOKEN" "$@"
}
mg "$BASE/v1/session"
mg "$BASE/v1/tasks/capability-options" | jq '.[] | {capability, displayName, version, effect}'
```

| 请求 | 返回值和用途 |
| --- | --- |
| `GET /v1/session` | `id, name, role, purpose, enabled, status, expiresAt, datasetIds, supportsFullyAutonomous`。`role` 为 `user` 或 `admin`。用 `id` 划分缓存和本地草稿 |
| `GET /v1/tasks/capability-options` | 数组，每项含 `capability, agentId, version, displayName, description, effect, defaultDelegation`。用 `capability` 填授权范围。以当前实例的就绪目录为准 |
| `GET /v1/tasks` | 当前身份可见的最近 50 单，按创建时间倒序。直接返回数组，每项含 `id, goal, state, executionMode, sourceSystem, transactionId, acceptanceMode, createdAt, updatedAt` |

个人账号的列表以自己发起的工单为主。团队成员共享的工单概要和文件需要去[事务](transactions.md)读取。客户端自己的历史记录应保存 `taskId`，以便打开早于最近 50 条的工单。

## 2. 上传附件并提交目标

没有附件时，跳过上传，直接发送 `{"goal":"列出已就绪的能力及用途","acceptanceMode":"human_review"}`。有附件时，每个文件单独请求一次，表单字段固定为 `file`，由 curl 设置 multipart 边界。

```bash
set -euo pipefail
printf '%s\n' '小周周四前核对公开报价。展台照片待认领。' > meeting.txt
upload=$(mg -F 'file=@meeting.txt;type=text/plain' "$BASE/v1/task-inputs/uploads")
uid=$(jq -er '.upload.id' <<<"$upload")
body=$(jq -n --arg file "$uid" '{
  goal:"将附件整理为行动清单。没有负责人的项目标记为待认领。请用表格直接回答。",
  sourceSystem:"api", acceptanceMode:"human_review", inputIds:[$file]
}')
created=$(mg -H 'Content-Type: application/json' -d "$body" "$BASE/v1/tasks")
task=$(jq -er '.taskId' <<<"$created")
printf '%s\n' "$task"
```

`POST /v1/task-inputs/uploads` 返回 `201`，请取 `upload.id`。同一对象还带 `displayName, originalFilename, mediaType, sizeBytes, sha256, expiresAt`。上传暂存 24 小时，提交后内容固定到工单。默认每份不超过 100 MiB、每单最多 25 份、总计 500 MiB，以实例配置为准。上传和下单必须使用同一身份。

`POST /v1/tasks` 成功通常返回 `201` 和下面的回执。此时应立即保存编号，再进入查询阶段。

```json
{"taskId":"75d98bf7-83a7-4c70-a226-7782f1ac9811","state":"planning"}
```

| JSON 字段 | 约定 |
| --- | --- |
| `goal` | 必填，去掉首尾空格后非空。把目的、可用资料、预期成果和验收条件写清楚 |
| `inputIds` | 可选，不重复的暂存上传 ID 数组。先保存用户选中的顺序 |
| `sourceSystem` | 自建应用使用 `api`（默认）。另有 `console`、`qizhi_desktop` |
| `acceptanceMode` | `human_review` 由人验收。默认 `platform_auto` 允许平台验收，仍需处理可能的等待状态 |
| `executionMode` | 默认 `standard`。`fully_autonomous` 仅限已登录的桌面来源并且搭配 `platform_auto`。定时任务由服务端设定 |
| `authorizedCapabilities` | 能力名数组。省略时规划可选非外部写入能力，默认转调仅限只读。显式 `[]` 表示空范围。若指定就列全本单允许的能力 |
| `authorizedDatasetIds` | [知识库 ID](knowledge.md) 数组。用户省略时按令牌范围，给出时必须在权限内。`[]` 关闭本单知识库访问 |
| `authorizedMcpTools` | 允许对外写入的工具及版本列表，形式为 `工具ID@版本`，默认空。只提交本单确实需要且已确认的版本 |

三类授权列表各最多 128 项，项内不得重复。能力名与数据集 ID 由字母、数字开头，余下可含 `. _ : -`，最多 160 字符。中台创建时固定授权版本。能力授权表示允许选择，实际编排以详情为准。

**普通创建接口没有按 `Idempotency-Key` 去重的逻辑。** 提交期间禁用按钮。如回执丢失，先查最近工单并核对发起人、目标和时间，避免直接再开一单。需要有归属、可按键重试的下单流程，使用[事务工单](transactions.md)。

## 3. 读取进度和当前交付

```bash
detail=$(mg "$BASE/v1/tasks/$task")
jq '{state:.task.state, revision:.task.revision_number, currentReviewId,
     answers:.delivery.answers, files:.delivery.artifactIds,
     questions:[.interactions[]|select(.state=="pending")]}' <<<"$detail"
```

`GET /v1/tasks/{taskId}` 返回嵌套对象。**列表取 `row.state`，详情取 `detail.task.state`**。工单原始字段如 `task.execution_mode`、`task.revision_number` 使用下划线。`plans, nodes, attempts, events, activities, workflow, capabilityCalls` 用于过程展示，`acceptanceRounds, revisions` 用于回看验收历史。

| `task.state` | 工作台动作 |
| --- | --- |
| `received`、`assembly_preparing`、`planning`、`planned`、`running` | 显示进度，定时重读或订阅事件。可提供停止操作 |
| `awaiting_user_input` | 查找 `interactions` 中 `state === "pending"` 的问题，展示补答表单 |
| `awaiting_review` | 展示本轮答复、文件和验收选项。完全自主任务交给中台处理 |
| `stopping` | 暂停重复提交，等待停止回执或刷新 |
| `accepted` | 本轮已验收，展示正式成果 |
| `planning_failed`、`failed`、`cancelled` | 停止自动刷新。展示失败阶段或停止结果，失败节点可查询是否可重试 |

推荐前台每隔数秒刷新详情，后台适当降低频率。对未知状态显示原值并允许手动刷新。切换工单、账号或卸载页面时取消上一次轮询，避免旧结果覆盖新工单。

**展示结果时只认当前的 `delivery`。**

- `delivery.answers[]` 每条包含 `nodeKey, title, body, format`。安全渲染正文，文字交付可以没有附件。
- `delivery.artifactIds` 按 ID 关联 `artifacts[].id` 显示本轮文件。`supportingArtifactIds` 为过程报告与参考文件。修订中若列表为空，先清掉上一轮的显示。
- `artifacts[]` 提供 `fileName, mediaType, sizeBytes, sha256, revision` 等。不要把服务端文件路径拼成 URL。

```bash
artifact=$(jq -r '.delivery.artifactIds[0] // empty' <<<"$detail")
if [ -n "$artifact" ]; then
  mg "$BASE/v1/tasks/$task/artifacts/$artifact" -o result.bin
  jq -er --arg id "$artifact" '.artifacts[] | select(.id==$id) | .sha256 + "  result.bin"' \
    <<<"$detail" | sha256sum -c -
fi
```

下载返回原始字节。正式客户端从响应的 `Content-Disposition` 或文件清单获取展示名，落盘前只取安全文件名。下载原始附件用 `GET /v1/tasks/{taskId}/inputs/{inputId}/download`，其中 `inputId` 取自当前详情的 `inputs[].id`，与上传阶段的 ID 分开使用。

## 4. 回答问题并恢复

`GET /v1/tasks/{taskId}/interactions` 取列表，`GET /v1/tasks/{taskId}/interactions/{interactionId}` 取单条。显示 `title, prompt`，根据 `responseSchema.properties`、`required`、`enum`、`additionalProperties` 构造表单。只有本次问题明确声明 `audience` 字段时，才使用下面的回答。为演示省略了可选附件。

```bash
question=$(jq -er '[.interactions[] | select(.state=="pending")][0].id' <<<"$detail")
key=$(python3 -c 'import uuid; print(uuid.uuid4())')
mg -H 'Content-Type: application/json' -H "Idempotency-Key: $key" \
  -d '{"response":{"audience":"项目组"},"message":"发给与会同事核对"}' \
  "$BASE/v1/tasks/$task/interactions/$question/respond"
```

`response` 必须是对象。`message` 是可选说明，最多 4,000 字。补附件先用 `POST /v1/tasks/{taskId}/inputs/uploads` 上传，再将 `upload.id` 放进同次回答的 `inputIds` 数组。成功回执形如 `{"interactionId":"…","state":"resuming"}`，随后重读工单。`POST /v1/tasks/{taskId}/interactions/{interactionId}/cancel` 会取消等待中的工作，操作前提示用户。

回答必须带 `Idempotency-Key`，限 1 至 160 位字母、数字、点、下划线和短横线。为每次新操作生成一个键并与原请求体一起保存，网络重试时复用同一键和内容。

## 5. 验收或要求修改

刷新详情并向用户展示这一版。把用户确认时看到的 `currentReviewId` 和 `task.revision_number` 一起提交。下面的命令会实际接收交付，只在对应用户已经确认时运行。

```bash
review=$(jq -ec 'select(.task.state=="awaiting_review") |
  {decision:"accept",reviewId:.currentReviewId,revisionNumber:.task.revision_number}' <<<"$detail")
key=$(python3 -c 'import uuid; print(uuid.uuid4())')
mg -H 'Content-Type: application/json' -H "Idempotency-Key: $key" \
  -d "$review" "$BASE/v1/tasks/$task/review"
```

`POST /v1/tasks/{taskId}/review` 的 `decision` 取值如下。无评估轮时保留 `reviewId: null`。过期的轮次须先刷新、重新展示，用户确认后再提交。

| 决定 | 何时用 | 成功后 |
| --- | --- | --- |
| `accept` | 接收当前成果 | `{"state":"accepted","decision":"accept"}` |
| `revise` | 目标没变，要求修改；可附 `message` 和 `inputIds` | `state: "planning"`，返回 `revisionId, revisionNumber` 等 |
| `amend` | 补充或改变需求。至少一条非空说明或一份附件 | 创建新修订，重新规划 |
| `rework`、`supplement` | 质检明确支持原有返工或补查操作时使用 | 返回 `running` 或 `planning`，不支持时重新读取详情 |

`revise` 和 `amend` 必须带幂等键，说明最长 4,000 字。邮件、飞书工单还要求当前修订号和幂等键。别把普通工单的 `accept` 当成幂等写入，超时后重新读取状态。兼容入口 `POST /v1/tasks/{taskId}/approve` 仅用于接受，正文可传同样的轮次与修订号。

## 6. 实时更新、失败与停止

- `POST /v1/tasks/{taskId}/events/stream-ticket` 带 Bearer 获取 `{ticket,expiresAt}`，默认有效期 60 秒，仅可消费一次。
- `GET /v1/tasks/{taskId}/events/stream?ticket=...` 返回 `text/event-stream`。先收到 `snapshot`，随后是带数字 `id` 的 `activity` 事件。断开后重新取票，支持自定义请求头的客户端使用 `Last-Event-ID` 传上次编号。浏览器原生 EventSource 无法设置该头，可关闭旧连接、取新票重新订阅并按 ID 去重。收到重要事件后再取详情。
- `POST /v1/tasks/{taskId}/stop` 返回 `200` 和 `state`，可能为 `cancelled` 或 `failed`。`409 task_stop_pending` 表示还未确认停止，可稍后再试。`task_already_finished` 应转去查看结果。
- `GET /v1/tasks/{taskId}/retry-options` 返回 `null` 就隐藏重试。否则读取 `nodeId, expectedAttemptId, currentVersion, versions`。确认修复后向 `POST /v1/tasks/{taskId}/retry-failed-node` 提交 `nodeId, expectedAttemptId` 和可选 `agentVersion`，只选 `versions` 中的版本。`200` 回执中的 `replayed` 表示是否复用了已有决定。再读原工单。

## 客户端要处理哪些错误

| HTTP | 处理建议 |
| --- | --- |
| 400 | 展示服务端 `message`，检查字段、授权名称和附件。表单需要保留已输入内容 |
| 401 | 请用户重新登录或联系管理员续期，停止之前的轮询 |
| 403 | 当前身份没有相应权限，例如选择了未授权的数据集 |
| 404 | 工单、事务或附件不存在，或当前身份不可见 |
| 409 | 冲突。刷新当前详情和可用动作，按 `code` 区分轮次、版本或停止冲突 |
| 5xx 或超时 | 带退避重试读取。写请求先核对是否已生效，按各接口的去重规则恢复 |

业务后端只向界面投影必要字段。`/internal/v1`、节点管理、渠道接入服务凭据及装配平台服务凭据均由对应服务保管。管理员接口应由单独管理功能调用。

源码依据见[工单控制器](https://github.com/frogchou/qizhi_mg/blob/03e4330/apps/control-plane/src/tasks/tasks.controller.ts)、[详情与验收](https://github.com/frogchou/qizhi_mg/blob/03e4330/apps/control-plane/src/tasks/tasks.service.ts)、[交付投影](https://github.com/frogchou/qizhi_mg/blob/03e4330/apps/control-plane/src/tasks/delivery-content.ts)和[实时事件](https://github.com/frogchou/qizhi_mg/blob/03e4330/apps/control-plane/src/observability/task-events.controller.ts)。
