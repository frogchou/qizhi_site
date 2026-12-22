# 工单网关 API

把一件事交给企业已经搭好的智能工厂，拿回一张单号，再凭单号取结果。这是第三方工作台最短的接入方式。下文用 Bash、支持 `--fail-with-body` 的 curl 和 jq 尝试一次。也可以直接运行 [Node.js 示例](../developer/workbench.md)。

[下载 OpenAPI 3.1](../../openapi/gateway.json) · [在接口浏览器里查找](explorer.md)

## 连接与身份

用网关的根地址作为 `BASE`，端口示例为 3014。不要填中台控制台或装配服务地址。客户端应通过自己的后端调用，生产环境使用 HTTPS。

```bash
BASE='https://gateway.example.com'
curl -fsS "$BASE/api/v1/info" | jq '{version, statuses, endpoints}'
curl -fsS -H 'Accept: text/markdown' "$BASE/info"
read -rsp '中台个人 Token: ' TOKEN
echo
```

两个说明地址都免认证。它们能在中台离线时返回静态说明。五个业务操作都要求请求头 `Authorization: Bearer <中台 Token>`，文件下载也一样。网关只认同一个 Token 从该入口创建的工单。网关没有列出全部历史工单的接口，自己的应用要保存回执。

| 操作 | 方法和路径 | 成功时 |
| --- | --- | --- |
| 提交 | `POST /api/v1/orders` | 202，工单回执 |
| 查询 | `GET /api/v1/orders/{orderId}` | 200，回执和当前状态 |
| 领取 | `GET /api/v1/orders/{orderId}/result` | 200，文字和文件清单 |
| 下载 | `GET /api/v1/orders/{orderId}/files/{fileId}` | 200，原始字节 |
| 停止 | `POST /api/v1/orders/{orderId}/stop` | 200，停止后的回执 |

## 第一步，提交并保存单号

给这次具体操作生成一个键，**在请求发出去之前保存**。同一次请求网络超时后，复用原键。不要重新执行生成键的那一行。

```bash
KEY="weekly-$(date +%s)-$$"
BODY='{"requirement":"例会记录：林舟周四发报价表，安装说明还没人认领。请列出待办事项，缺负责人或期限时标记待确认，附原话。"}'
if RECEIPT=$(curl --fail-with-body -sS "$BASE/api/v1/orders" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Idempotency-Key: $KEY" \
  -H 'Content-Type: application/json' --data "$BODY"); then
  ORDER_ID=$(jq -er '.orderId' <<<"$RECEIPT")
  printf '%s\n' "$ORDER_ID"
else
  unset ORDER_ID
  printf '%s\n' "$RECEIPT" >&2
fi
```

拿到单号再继续。没有拿到单号时，先看文末的错误处理。下例是回执的结构示意。ID 是网关生成的小写 UUID，时间按 ISO 8601 传输。

```json
{
  "orderId": "a4fd48cf-f967-48bb-a60f-c5cf8a8d6258",
  "status": "running",
  "createdAt": "2026-12-18T02:00:00.000Z",
  "updatedAt": "2026-12-18T02:00:01.000Z"
}
```

- JSON 只接收 `requirement`。原文最多 32,000 个 UTF-16 代码单元，去除首尾空白后须有内容，不可包含空字符。不要加入模型、知识库 ID、所有者或验收参数。
- `Idempotency-Key` 可选，允许字母、数字、点、下划线和短横线，1 至 160 个字符。相同中台 Token 和键遇到相同内容返回同一单的当前回执。换内容会返回 409。不传键就没有这项去重保障。
- 要改需求，先确认旧单状态，决定是否停止，再给新业务动作分配新键。

### 带文件的提交

这是一张新单。重复 `file` 字段，文本字段 `requirement` 只传一次。让 curl 自动生成表单边界。

```bash
curl -fsS "$BASE/api/v1/orders" \
  -H "Authorization: Bearer $TOKEN" -H "Idempotency-Key: ${KEY}-files" \
  --form-string 'requirement=对比两版会议记录，按负责人列出变化，交付 CSV。' \
  -F 'file=@last.md' -F 'file=@this.md'
```

文件不可为空。默认每份最多 100 MiB、最多 25 份、合计最多 500 MiB，部署可调整。重试需保持顺序、文件名、媒体类型和文件内容一致。

## 第二步，轮询到终态

```bash
for i in {1..150}; do
  STATE=$(curl --fail-with-body -sS -H "Authorization: Bearer $TOKEN" \
    "$BASE/api/v1/orders/$ORDER_ID") || { printf '%s\n' "$STATE" >&2; break; }
  case "$(jq -r '.status' <<<"$STATE")" in
    queued|running) sleep 4 ;;
    succeeded) echo '已验收，可以领取'; break ;;
    failed|cancelled) jq '{status,error}' <<<"$STATE"; break ;;
    *) echo '状态不明，保留原始回执并停止轮询'; break ;;
  esac
done
```

`queued` 表示已收单，`running` 还包括规划、执行、代答和验收。每 3 到 5 秒查询一次即可。达到本地等待上限后保留单号，稍后继续查。关闭页面不会取消工单。

网关会按规则回答部分问题，最多处理 5 轮。需要额外授权、缺少必填内容等情况可能失败。进入最终待验收的网关工单会自动接收，即便质检有保留意见。若发布前必须有人审核，请改走[中台人工验收流程](../factory/api.md)。

## 第三步，展示结果和下载

仅在 `succeeded` 后请求成果。前两步如果失败，请先看后面的错误处理。

```bash
RESULT=$(curl -fsS -H "Authorization: Bearer $TOKEN" \
  "$BASE/api/v1/orders/$ORDER_ID/result")
jq '.result | {text, format, answers, files}' <<<"$RESULT"
```

```json
{
  "orderId":"a4fd48cf-f967-48bb-a60f-c5cf8a8d6258",
  "status":"succeeded",
  "result":{
    "text":"安装说明：负责人、期限待确认。报价表：林舟，周四。",
    "format":"text",
    "answers":[{"title":"行动清单","format":"text","body":"安装说明：负责人、期限待确认。报价表：林舟，周四。"}],
    "files":[]
  }
}
```

`text` 是把所有 `answers[].body` 用两个换行拼成的。任一段为 Markdown 时，总格式为 `markdown`。可逐段按 `format` 渲染，禁用原始 HTML。正文或文件列表可能为空。文件项含 `fileId`、`name`、`sizeBytes`、相对路径 `downloadUrl`。展示原名，保存时用唯一文件名。

```bash
FILE_ID=$(jq -r '.result.files[0].fileId // empty' <<<"$RESULT")
if [[ "$FILE_ID" =~ ^[0-9a-f-]{36}$ ]]; then
  curl -fsS -H "Authorization: Bearer $TOKEN" \
    "$BASE/api/v1/orders/$ORDER_ID/files/$FILE_ID" -o "$FILE_ID.bin"
fi
```

如果用 `downloadUrl`，只接受同一网关下该单的相对下载地址，避免把凭证带给其他主机。

## 停止一张仍在运行的工单

以下请求没有正文。对已经停止的单重复调用是允许的，已验收或失败的单不能再停止。停止只能中止后续工作，已经执行的外部操作无法自动撤回。

```bash
curl -fsS -X POST -H "Authorization: Bearer $TOKEN" \
  "$BASE/api/v1/orders/$ORDER_ID/stop"
```

## 错误与重试

先看 HTTP 状态。业务执行失败时，查询本身依然可以返回 HTTP 200，此时 `status` 为 `failed`，请显示 `error.code`、`error.message` 和单号。

| 反馈 | 应用处理 |
| --- | --- |
| 400、413、415 | 检查字段、幂等键、上传体积与请求格式，读取错误正文的 message |
| 401 | 检查个人 Token 是否有效、过期或停用，停止自动重试 |
| 404 | 核对路径、账号、单号、交付文件归属，确保 ID 为返回的小写 UUID |
| 409 | 可能是同键异内容、结果未就绪或当前不可停止，先查询原单 |
| 502、连接中断 | 延迟重试并限制次数。下单重试必须沿用原键和原内容 |
| PLANNING_FAILED、EXECUTION_FAILED | 分别检查可用能力和工单执行记录，保留单号 |
| MISSING_INPUT、INTERACTION_LIMIT | 把必要资料和判断条件写清，再用新键提交 |
| AUTHORIZATION_REQUIRED | 转交能处理授权的负责人，使用有人值守的入口 |
| ORDER_TIMEOUT | 服务端返回处理超时时，保留单号并检查是否已有部分成果 |

[查看真实控制器](https://github.com/frogchou/qizhi_mg/blob/03e433081c60a6f5c70428a017e86c19d4966638/apps/control-plane/src/api-gateway/orders.controller.ts) · [网关代答和验收逻辑](https://github.com/frogchou/qizhi_mg/blob/03e433081c60a6f5c70428a017e86c19d4966638/apps/control-plane/src/api-gateway/worker.ts)
