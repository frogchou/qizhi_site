# 用事务延续一项工作

连续跟进十次周会，如果每次都要重传十份纪要、重说十遍“负责人不明时填待认领”，就很费劲。你可以把这十次工作放在一个叫“展会筹备”的**事务**里。每周开一张新工单，沿用项目资料和团队确认过的做法。

## 建一个团队能接手的项目夹

1. 打开中台控制台的「事务」，点「新建事务」。填入名称“展会筹备”，在说明里写清跟进内容、谁看结果、交付格式。
2. 最初选个人范围，建立“纪要”和“清单”两个目录，分别注明用来存原始资料和每周行动清单。
3. 在事务内点「发起工单」，上传周会纪要，请智能体按约定格式整理。在「工单文件」里用「归类附件」把原件归入“纪要”。归类是可选的。
4. 验收后在「历史与文件」找回结果。大家达成共识后，由负责人在「正式记忆」记下“未指定负责人时必须填待认领，不推测人名”。
5. 需要同事接手时，先检查历史记录，再到「成员与设置」调整可见范围。若要换负责人，先让对方成为参与者，再单独移交。

**邀请成员会开放已有的项目历史。** 新成员能查看以往工单的原始需求、发起人、状态、上传件、生成文件和验收归档。尚未验收的生成文件也可能可见。个人交互回答、执行日志和个人工作记录仍由发起人查看，补答和验收也由发起人操作。敏感材料建议放在单独的个人事务内。

## 分清三类可复用的信息

| 想保留什么 | 放在哪里 | 如何更新 |
| --- | --- | --- |
| 原始纪要、报价单 | 工单附件，按需要归入事务资料目录 | 上传新版本时保留来源，避免覆盖原件 |
| 本周办了什么、交付了哪些文件 | 工单历史、工作记忆和归档结果 | 中台记录并归档，工作台读取记录和结果 |
| 团队以后必须遵守的规则 | 正式记忆 | 负责人新增、替换或撤销，保留变更关系 |

给智能体下单时，告诉它要参考的目录和规则，写明本次要更新什么。工作台使用下面的接口访问项目，不需要拼接服务器上的文件路径。`archivePending` 大于零时，稍后再读详情确认归档进度。

## 接口约定

下文沿用[直连工单接口](api.md)的个人 Bearer Token 和 Bash 函数 `mg`，解析命令需安装 `jq`。所有路径都以 `/v1/transactions` 开头，表中的 `{id}` 是事务 ID。先用 `GET /v1/transactions` 列出当前身份能进入的事务。`GET /v1/transactions/people` 返回可选成员数组，元素含 `id` 和 `name`。

```bash
project=$(mg "$BASE/v1/transactions" -H 'Content-Type: application/json' -d '{
  "name":"展会筹备",
  "description":"每周整理会议纪要，跟进责任人和到期日。",
  "scope":"personal",
  "directories":[
    {"path":"纪要","purpose":"原始会议记录"},
    {"path":"清单","purpose":"每周行动清单"}
  ]
}')
TX=$(jq -er '.id' <<<"$project")
URL="$BASE/v1/transactions/$TX"
mg "$URL" | jq '{id,name,version,scope,status,canManage,owner,decisions}'
```

`POST /v1/transactions` 返回 201 和事务详情。创建时 `description` 必填，1 到 8000 字。可指定 `name`（1 到 120 字）和 `directories`，没有目录可传 `[]`。两项都指定可跳过自动生成。缺项时可能需要模型参与。

- `directories` 最多 32 项。`path` 为不超过 200 字的相对路径，用正斜杠分层，规范化后忽略大小写去重，顶层保留 `tasks`、`results`、`memory`。`purpose` 为 1 到 400 字。
- `scope` 默认 `personal`。`members` 指定成员，`organization` 面向组织。仅指定成员范围填写 `memberIds`，使用有效、不重复的用户 ID，排除负责人。
- `GET /v1/transactions/{id}` 返回当前详情。示意响应节选如下。`version` 代表事务版本，和工单修订号分开维护。

```json
{
  "id":"b4504794-8595-4bcf-b56e-92461e78dc4d",
  "name":"展会筹备","scope":"personal","status":"active",
  "canManage":true,"version":1,"everShared":false,
  "tasks":[],"memory":[{"kind":"initialized","summary":"已建立事务：展会筹备"}],"decisions":[],
  "nextTasks":null,"nextMemory":null
}
```

详情还包含 `creator`、`owner`、`members`、`directories` 等。工单条目含 `id, goal, state, revision, mine, requester, shared, createdAt`，用 `mine` 区分个人操作与共享查看。记忆条目含 `id, taskId, kind, summary, results` 等。`decisions` 表示当前生效的正式记忆。

首屏每类最多 50 条。若 `nextTasks` 有值，调用 `GET /v1/transactions/{id}/pages/tasks/{nextTasks}`。若 `nextMemory` 有值，调用 `GET /v1/transactions/{id}/pages/memory/{nextMemory}`。续页读 `items` 和 `next`，直到 `next` 为空。

## 发起工单和读取共享文件

先用[上传接口](api.md)取得新的 `upload.id`，保存为 `INPUT_ID`。新建事务工单沿用独立工单字段，再带上当前 `version`。例子中的幂等键代表同一次点击，重试要复用，下一次新工单要换键。

```bash
VER=$(mg "$URL" | jq -er '.version')
body=$(jq -n --arg file "$INPUT_ID" --argjson v "$VER" '{
  version:$v,goal:"依据本周纪要更新行动清单，沿用正式记忆中的规则。",
  inputIds:[$file],acceptanceMode:"human_review"
}')
order=$(mg "$URL/tasks" -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: meeting-2026-w50-01' -d "$body")
TASK=$(jq -er '.taskId' <<<"$order")
mg "$URL/files/$TASK" | jq '{inputs,artifacts}'
```

`POST /v1/transactions/{id}/tasks` 返回 `taskId` 和 `state`。该路由支持可选的 `Idempotency-Key`（1 到 160 个英文字母、数字、点、下划线或连字符）。同一发起人在同一事务中按原键重放相同请求，可取回原工单和当前状态。相同键换请求内容或使用过期版本可能返回 409。先重读并让用户确认变更。

| 方法和相对路径 | 作用与参数 |
| --- | --- |
| `GET /{id}/files/{taskId}` | `inputs[]` 含 `id, displayName, mediaType, sizeBytes, canClassify`，`artifacts[]` 含 `id, fileName, mediaType, sizeBytes` |
| `GET /{id}/files/{taskId}/inputs/{fileId}` | 下载上传原件，返回文件流 |
| `GET /{id}/files/{taskId}/artifacts/{fileId}` | 下载生成文件，返回文件流 |
| `GET /{id}/results/{memoryId}/{index}` | 按 `memory[].id` 和其 `results` 数组从 0 开始的下标下载归档结果 |
| `POST /{id}/materials` | 归类可用附件，传 `{"taskId":"…","inputId":"…","directory":"纪要","version":1}`，以 `canClassify` 和当前目录为准 |

## 管理成员、规则和结束状态

更新前读取最新详情。建议以下所有请求都加入数值型 `version`，用来校验参与范围是否已变化。它不会随每次目录编辑更新。遇到 409 先刷新界面，避免覆盖其他人的修改。

| 操作 | 方法和相对路径 | 除版本外的请求体示例 |
| --- | --- | --- |
| 修改目录 | `PATCH /{id}` | `{"directories":[{"path":"纪要","purpose":"存原始记录"}]}`，按路径添加目录或更新用途，未列出的目录保留 |
| 确认共享 | `PATCH /{id}` | `{"scope":"members","memberIds":["成员ID"],"confirmSharing":true}`，给出完整名单 |
| 移交负责人 | `PATCH /{id}` | `{"transferTo":"现有参与者ID"}`，单独提交 |
| 完成或重开 | `PATCH /{id}` | `{"status":"completed"}` 或 `{"status":"active"}` |
| 新增正式记忆 | `POST /{id}/decisions` | `{"summary":"缺负责人时写待认领"}`，最多 4000 字，可带来源 `taskId` |
| 替换正式记忆 | `POST /{id}/decisions` | `{"summary":"缺负责人时标红并写待认领","replacesId":"现行记忆ID"}` |
| 撤销正式记忆 | `POST /{id}/decisions/{memoryId}/revoke` | 仅传版本即可 |

活跃事务的参与者可以维护资料目录、归类附件、发起自己的工单。负责人管理成员、正式记忆和事务状态。扩大可见范围前让用户读完共享提示，明确确认后再传 `confirmSharing:true`。改变范围需先结束未完成工单，移除某位成员需要先处理他的在途工单。个人事务需先共享才能移交。移交后原负责人仍在项目中，创建人记录保留。已完成事务可查看和移交，需要继续工作时先重开。

[事务控制器源码](https://github.com/frogchou/qizhi_mg/blob/03e4330/apps/control-plane/src/transactions/transactions.controller.ts) · [协作流程说明](https://github.com/frogchou/qizhi_mg/blob/03e4330/docs/runbooks/transaction-collaboration.md)
