# 装配平台 HTTP API

用这组接口把“创建智能体、讨论做法、生成候选、提交审核”接到自建工作台。面向使用者的工单由中台承接。装配平台的 `/agents` 列出开发中的项目，工单需要另查中台已就绪的能力。

[下载 OpenAPI 3.1 契约](../../openapi/studio.json) · [按顺序运行完整示例](workflow.md) · [配置服务与密钥](install.md)

## 地址、鉴权和返回值

所有路径都相对装配服务的 **`/v1/assembly`**。例如，在装配服务主机上验证本机默认监听地址。

```bash
curl -fsS -H "Authorization: Bearer $STUDIO_API_KEY" \
  http://127.0.0.1:3020/v1/assembly/health
```

- 每次请求都带 `Authorization: Bearer <装配平台专用密钥>`，包括健康检查与下载。服务端持有这份密钥的调用者可以管理装配项目。多用户工作台要在自己的后端做身份与项目访问控制。
- 默认使用 UTF-8 JSON 对象，成功状态为 HTTP 200。下载返回文件字节，错误通常为 `{"message":"具体原因"}`。JSON 写入默认上限 512 KiB，工作区资料和候选导入另有约定。
- 路径段限 1 至 164 个 ASCII 字母、数字、点、下划线或连字符，单独的 `.` 和 `..` 无效。文件通过编号读取。业务自定义名、中文路径等放在请求体中。
- 保留服务未识别的新增响应字段。工作台保存 `agentId`、`version`、`revision`、`operationId`、`packageDigest`、`trialId`、`taskId` 时要分别存储。版本号表示开发目标，修订号检测并发编辑，包摘要锁定一次生成的具体内容。

## 健康与资源发现

| 方法与路径 | 返回与用法 |
| --- | --- |
| `GET /health` | 核对 `status="ok"`、`service="qizhi-assembly-platform"`、`apiVersion=1`。 |
| `GET /contract` | 读取 `apiVersion`、`role`、可选的 `supportedRoles`、`options`、`agentRules`、`releases`、`transactions` 和 `workspaces`。按实例实返值判断。 |

先检查 `options.resourceCatalogStatus.test` 和 `.production`，各自含 `state` 与 `unavailableCategories`。从 `options.skills`、`options.mcpTools`、`options.datasets`、`options.capabilities` 取目录项。提交项目配置时用目录的 `id`，不要自行拼接显示名。

| 目录 | 项目字段 | 如何选择 |
| --- | --- | --- |
| `skills`、`mcpTools` | `skills`、`mcpTools` | 用目录返回的 `id@version` 字符串。生成时每类最多 16 项，需核验版本和摘要。 |
| `datasets` | `datasetIds` | 用知识库标识。原生会话下空列表沿用工单授权，非空限制在选中集合和实际授权的交集。 |
| `capabilities` | `capabilities` | 用业务能力标识。核对服务方、版本、调用效果、`inputSchema` 和 `resultSchema`。 |

检查单项的 `availability.test` 和 `.production`。值为 `true` 表示可用，`false` 表示不可用，`null` 表示尚不能确认。出现 `conflict:true` 时两个目标的声明不一致，目录优先展示正式端。生成前后资源摘要或能力契约发生改变，需要重新核对草稿。如果 `agentRules.build` 为空，请管理员检查构建镜像。

## 项目与修订

| 方法与路径 | 请求与响应 |
| --- | --- |
| `GET /agents` | 返回 `{items:[...]}`。每个项目包含当前版本与修订号、资源选择、候选列表和整个项目最近一次操作。 |
| `POST /agents` | 必填 `displayName`，可传 `agentId`、`description`、`version`。成功返回项目详情。重复标识返回 409，包括已归档的标识。 |
| `GET /agents/{id}` | 返回当前开发版本的 `messages`、`draft`、`latestOperationId`、`latestOperation`，以及项目的 `materialPaths`、`versions`、`config` 和 `resourceOverrides`。 |
| `PATCH /agents/{id}` | 可改 `displayName`、`description`、`version`、`useRuntimeNative` 和四种资源数组。建议传最新的整数 `revision`。返回新详情。 |
| `DELETE /agents/{id}` | 归档编辑项目，返回 `{"archived":true}`。有作业在执行会返回 409。工厂版本的生命周期独立管理。 |

项目名最多 160 字，描述最多 16,000 字。标识最多 96 字符，正则为 `^(?!mg-)[a-z][a-z0-9]*(?:-[a-z0-9]+)*$`。省略时服务分配标识。开发版本默认 `1.0.0`，为三段最多九位的非负整数，各段除 0 外无前导零。

新建请求示例。

```json
{"displayName":"每周报价核对员","agentId":"quote-review","version":"1.0.0"}
```

新建后可按以下字段渲染页面，示例节选了响应中需要处理的字段。

```json
{
  "agentId":"quote-review","displayName":"每周报价核对员",
  "version":"1.0.0","revision":1,"latestOperationId":null,
  "messages":[],"versions":[],"materialPaths":[],
  "draft":{"state":"empty","canGenerate":false,"config":null}
}
```

资源字段省略时沿用原决定，传数组时固定选择，传 `null` 时交回助手推荐。传空数组可明确清空固定选择，知识库的运行时可见性按上表判断。每类请求最多 128 个字符串，每项 1 至 240 字，保存时去重。先选资源再核对草稿，以免项目修订变化使旧草稿过期。

## 工作区与资料上传

| 方法与路径 | 请求与响应 |
| --- | --- |
| `GET /agents/{id}/workspace` | 默认读取最近候选对应的公开源码，可用 `?basePackageDigest={digest}` 选择基线。响应含 `agentId`、`revision`、`basePackageDigest`、`files`、`sourceFiles`、`skipped`。 |
| `POST /agents/{id}/workspace` | JSON 仅含 `revision`、`files`。每个文件仅含 `path`、`content`。同路径替换，保留其余文件，返回工作区。 |
| `POST /agents/{id}/workspace-zip?revision={revision}` | `Content-Type: application/zip`，请求体为 ZIP 字节，返回工作区。 |
| `POST /agents/{id}/workspace-upload?revision={revision}&upload={uuid}&offset={bytes}&final={0或1}` | `application/octet-stream`，分块上传一批文件。中间块返回下一字节位置 `{"offset":4194304}`，末块整体提交后返回工作区。 |

```json
{"revision":1,"files":[{"path":"采购/规则.md","content":"按币种分别汇总。"}]}
```

`files` 为资料，`sourceFiles` 为选定基线的公开源码。文件信息含 `path`、`bytes`、`sha256`、`content`。检查 `skipped`，并处理 `binary`、`truncated`、`sensitive` 标记。资产预览可能截断或隐藏，二进制资产的 `content` 为空字符串。请保留原件。内容变更后使用返回的新修订号。重复提交相同内容可能沿用原修订号。

**分块格式**。每个文件先写一行 UTF-8 JSON，再写一个 LF 字节，随后写指定长度的原始字节。连续拼接多个文件，文件正文与下一文件头之间没有额外换行。

```json
{"kind":"text","path":"guide.md","size":3}
```

上例头部后接 LF 和 `abc` 三字节。文件类型支持 `text` 和 `zip`。为整批分配一个小写、带连字符的 UUID，首块 `offset=0`，后续使用服务器返回的偏移，保持相同的修订号和 UUID。可在任意字节处分块，桌面使用 4 MiB。只在末块传 `final=1`。中断或偏移冲突时先查工作区，再用新 UUID 从头传。服务器会在新批次开始时清理超过一天的未完成上传。

## 对话、生成和轮询

| 方法与路径 | 请求与响应 |
| --- | --- |
| `POST /agents/{id}/messages` | 必填 `message`、`requestId`，可传 `revision`、`basePackageDigest`。消息最多 16,000 字。返回操作编号和状态。 |
| `PATCH /agents/{id}/draft` | 仅当 `draft.canGenerate=true` 且当前没有作业时，可提交 `revision` 和下方五个完整字段。返回更新后的详情。 |
| `POST /agents/{id}/generate` | 确认生成时仅传 `revision` 和 `requestId`。旧式单轮模式传 `instruction`，可加 `revision`、`requestId`、`basePackageDigest`。返回操作编号和状态。 |
| `GET /operations/{operationId}` | 返回 `operationId`、`kind`、`state`、`message`、`packageDigest`，可带最近 200 条按时间正序的 `progress` 事件。 |

发送消息与编辑就绪草稿各有独立的请求体。示例修订号需替换为详情中的实际值。

```json
{"message":"核对每周报价，按币种分别加总并列出重复单号。","requestId":"chat-quote-1","revision":1}
```

```json
{
  "revision":2,
  "displayName":"每周报价核对员",
  "description":"按周核对成交报价。",
  "workflow":"读取附件，剔除重复单号，分币种汇总成交额，列出异常行。",
  "capability":"sales.quote_review",
  "criteria":["每个币种单独合计","重复单号的所有记录都标出行号"]
}
```

草稿名、说明、流程、能力标识分别最多 160、16,000、40,000、160 字，不能为空。能力标识至少两段小写点分，每段以字母起始、可含数字和下划线，保留前缀为 `platform.`。验收要求最多 128 项，每项 1 至 1,600 字，去除两端空格后不可重复。

**异步操作的处理顺序**

1. 将 `{"operationId":"…","state":"queued"}` 中的编号与原请求一起持久化。每个项目同一时间只能有一个对话或生成作业。
2. 轮询作业。遇到 `queued` 或 `running` 继续等待。若为 `failed`，显示返回的 `message`，刷新详情后用新编号重新发起已确认的操作。
3. 对话作业 `completed` 后读项目详情。助手消息的 `outcome` 可为 `answer`、`clarification`、`partial`、`draft` 或 `stale`。按 `draft.state` 和 `canGenerate` 决定下一步。只有 `ready` 允许确认生成。收到 `empty`、`clarification`、`partial`、`stale` 时，分别引导描述工作、回答问题、查看未满足要求、重新核对当前版本。
4. 生成作业 `completed` 后核对 `packageDigest` 和项目的 `versions[]`。下载与提审使用完整摘要。

`requestId` 按项目去重，长度 1 至 160，允许 ASCII 字母、数字、点、下划线、冒号和连字符。超时后用**原请求体和相同编号**重发，可取回原作业。改了请求内容或从对话切换到生成时，换新编号。重启服务会将未完成作业标成失败。

## 候选包与源码

下表中的 `{digest}` 是 64 位小写十六进制的封包摘要。使用生成回执或 `seal.json` 的 `packageDigest`，对下载 ZIP 文件重新做字节哈希会得到不同用途的值。

| 方法与路径 | 请求与响应 |
| --- | --- |
| `POST /agents/{id}/candidates` | 传 `packageDigest` 和 `archiveBase64`。校验归属与封包后返回 `agentId`、`version`、`packageDigest`、`state="candidate"`。 |
| `GET /agents/{id}/candidates/{digest}/archive` | 返回 ZIP 附件，包含随包配置和资源原件。 |
| `GET /agents/{id}/candidates/{digest}/files` | 返回 `packageDigest`、`files[]`。每项含 `index`、`path`、`bytes`、`sha256`、布尔值 `text`。 |
| `GET /agents/{id}/candidates/{digest}/files/{index}` | 返回该文件元数据和 `packageDigest`、`page`、`pages`、`content`。二进制正文为 `null`。 |
| `GET /agents/{id}/candidates/{digest}/files/{index}/pages/{page}` | 文件索引和页码均从 0 开始，各最多 6 位数字，页大小为 32,768 个 Unicode 字符。 |

候选导入 JSON 上限 200 MiB，压缩包最多 145 MiB。解压后普通程序限制 600 个文件、144 MiB，`skill-assets/` 和 `build.json` 另计。文件数量和大小规则与工作区上传不同。下载原包时按授权范围保管随包原件。

## 试跑、补问和验收

| 方法与路径 | 请求与响应 |
| --- | --- |
| `POST /uploads` | multipart 表单字段 `file`，一次一个非空文件。响应含 `upload.id` 和 `upload.expiresAt`。装配层请求上限 101 MiB，中台还会检查自身附件限制。 |
| `POST /agents/{id}/trials` | 传 `packageDigest`、`requestId`、`goal`，可带 `trialMode`、`inputIds`、`input`。返回 `trialId`、`taskId`、`state`、`trialMode` 及可能的 `transactionId`。 |
| `GET /trials/{trialId}` | 读取 `state`、`run.packageDigest`、`run.reviewId`、`run.businessReview`、`readyForPromotion` 和可能的签名 `receipt`。 |
| `GET /trials/{trialId}/task` | 返回工单详情。状态在 `task.state`，同级还有 `interactions`、`artifacts`、`delivery`、`nodes` 等。 |
| `POST /trials/{trialId}/interactions/{interactionId}/respond` | 传符合问题 `responseSchema` 的 `response` 对象，可附 `message` 和去重的 `inputIds`。传 `requestId` 或 `Idempotency-Key` 请求头。收到 `interactionId` 和 `state="resuming"` 后刷新工单。 |
| `GET /trials/{trialId}/artifacts/{artifactId}` | 从当前工单的 `artifacts[].id` 取标识，返回文件流。 |
| `POST /trials/{trialId}/stop` | 发送 `{}` 请求停止，返回 `state`，取值为 `cancelled` 或 `failed`。刷新试跑确认实际结果。 |
| `POST /trials/{trialId}/accept` | 业务人员认可交付后传 `feedback` 和当前轮次的 `reviewId`。返回最新试跑详情。 |

独立试跑使用 `standalone`，复用本候选的测试事务使用 `test_transaction`。不得指定正式事务。附件编号放在 `inputIds`，`input` 是额外的结构化字段，不能包含 `brief` 或 `referenceMaterials`。同一试跑请求编号和相同内容可重试，换样例或换包要换编号。

当工单等待用户补充时，从 `interactions[]` 中取当前问题的 `id`、`prompt` 和 `responseSchema`。按实际结构校验答复。为兼容中台，补问请求编号只用 1 至 160 位 ASCII 字母、数字、点、下划线和连字符。回答文字最多 4,000 字。验收前请核对 `state=awaiting_review`，查阅实际交付并携带刚读取的 `run.reviewId`。回执可用的判断条件是 `readyForPromotion=true` 且返回了 `receipt`。

## 送审和发布状态

| 方法与路径 | 请求与响应 |
| --- | --- |
| `POST /agents/{id}/releases` | 主动提审传 `{"submissionMode":"manual_review","packageDigest":"完整摘要"}`，可附同一候选的 `trialId`。已有认可回执时可仅传 `{"trialId":"试跑编号"}`。 |
| `GET /agents/{id}/releases/{version}` | 读取本装配平台已登记的版本并刷新正式中台状态。返回 `agentId`、`version`、`packageDigest`、`status`。 |

判断上线以 `status=ready` 为准。首次受理一般为 `pending_review`。相同版本、相同摘要重复提交可返回 `reused:true`，保留首次提审材料。同一版本已登记其他摘要或已退役时，升级版本重新生成。项目中 `versions[].state="pushed"` 只说明推送过，继续核对 `releaseStatus`。

## 错误处理

| HTTP 状态 | 工作台该做什么 |
| --- | --- |
| 400、415 | 检查字段、正文编码与媒体类型，区分文本资料、ZIP 原件和候选 JSON。 |
| 401、403 | 先检查健康接口。健康正常时再检查集成密钥、目标中台角色和回执。 |
| 404 | 核对项目是否归档、试跑是否由当前平台发起、候选归属、文件编号或版本登记情况。 |
| 409 | 看 `message`。修订冲突时刷新并合并修改，操作冲突时查询原作业，版本占用时创建新版本。 |
| 413、507 | 分别排查传输或封包限制、存储空间不足。 |
| 422、500、502、503 | 查看装配引擎消息、服务日志与中台连接。结果不确定时先按编号查询，避免重复创建。 |

源码核对基于装配平台 `1a7d40d` 的 `server.py`、`store.py`、`conversation.py`、`studio.py`、`client.py` 和 `engine.ts`，试跑转发字段对照中台 `03e4330` 的 `trials.controller.ts` 与任务服务。
