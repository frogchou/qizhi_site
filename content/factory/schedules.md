# 定时任务、邮件和飞书

想在每个工作日早上收到一份简报？把定时任务想成一只会递交工单的闹钟。九点响一次，中台就开一张新的工单。九点是开始干活的时间，收到简报还要等任务完成和消息投递。

## 在控制台安排一次例行工作

1. 用个人 Token 登录。选「绑定邮箱」，输入你的发件地址并把收到的六位验证码填回来。也可以在「绑定飞书」生成配对码，私聊发给企业的栖知机器人，回到控制台核对身份后确认。
2. 在「定时任务」点「新建定时任务」。选一个时间，或填 `0 9 * * 1-5`。选择邮件、飞书私聊或两者。
3. 第一次建议填“请列出平台目前可用的能力和各自的用途，直接用中文回答”。点「创建并启用」，核对下次执行时间，之后可以关闭浏览器。
4. 在「执行记录」点「刷新」。点「查看工单」看本次答复、下载文件。通知包含工单号和正文，交付文件从中台按原权限下载。
5. 跑通后再换为真实需求。例如团队已开通联网研究能力，可以这样写。

> 检索过去 24 小时行业协会公开发布的展会通知，列出时间、地点、报名截止日和原文链接。只收录能查到原始通知的活动，按报名截止日排序。无新通知就直接说明。请把结果写进答复。

**提前说清信息不够时怎么办。** 每次运行都以计划所属用户的权限开单，系统自动处理和验收。执行途中不会等你补材料或确认。若必须依赖缺少的文件、身份或判断才能继续，查看失败说明，补齐条件后修改计划。

## 也可以直接发消息办事

部署方需要先启用对应的渠道网关。绑定自己的身份后，可以用两种方式临时开单。

- **邮件**。从登记邮箱给服务地址发新邮件，正文写需求，随信带附件。若收到身份核实邮件，核对内容后直接回复，首行写“确认”。需要补资料时回复对应的问题邮件。验收时回复最新的验收邮件，单独写“通过”，或写“要求修改”并附意见。保持在原会话，避免把补充材料当成新需求。
- **飞书**。配对后按企业机器人的提示提交需求。群内事务以企业应用、租户和群会话区分。新人可能复用之前已共享且未撤回的群资料和成功交付的成果。私聊、个人附件、工单明细和验收权限仍受原发起人身份限制。

计划通知只发给计划所属用户已绑定的渠道，不能任意指定收件人或群。需要人逐轮确认的任务更适合通过普通工单办理。

## 绑定接口

以下接口使用[中台个人 Bearer Token](api.md)。邮箱验证码和飞书配对码只在绑定过程中使用，避免记入工作台日志。

| 方法和路径 | 请求和下一步 |
| --- | --- |
| `GET /v1/me/email` | 查看 `serviceAddress` 和可能存在的 `binding`、`pending` |
| `POST /v1/me/email/verification` | 发送 `{"action":"bind","address":"reader@example.org"}` 或 `{"action":"unbind"}`。重读状态取 `pending.id` |
| `POST /v1/me/email/confirm` | 提交 `{"id":"待验证ID","code":"六位数字"}`。验证码有效 10 分钟，发送受每分钟 1 次、每小时 6 次限制 |
| `GET /v1/me/feishu` | 查看 `binding` 和 `pending`。私聊配对后检查 `pending.openId`、`pending.tenantKey` |
| `POST /v1/me/feishu/pair` | 无需正文。仅向本人显示返回的配对码，让本人私聊发送给机器人 |
| `POST /v1/me/feishu/confirm` | 用户确认待配对身份后提交 `{"id":"待配对ID"}` |
| `POST /v1/me/feishu/unbind` | 本人确认后解除绑定 |

## 创建和修改计划

沿用[直连接口](api.md)的 Bash 函数 `mg` 和 `BASE`。先查可用绑定，再创建。下面的例子先保存为暂停状态，确认时间后再启用。即使创建时暂停也需要对应渠道已绑定。

```bash
URL="$BASE/v1/schedules"
mg "$URL" | jq '.owners'
saved=$(mg "$URL" -H 'Content-Type: application/json' -d '{
  "cron":"0 9 * * 1-5",
  "goal":"请列出平台目前可用的能力和各自的用途，直接用中文回答。",
  "channels":["email"],"enabled":false
}')
echo "$saved" | jq '{id,version,nextAt}'
ID=$(jq -er '.id' <<<"$saved")
```

`GET /v1/schedules` 返回 `{items,owners}`。`owners[]` 含 `id,name,email,feishu`，后两项为是否已绑定的布尔值。`items[]` 含 `id,goal,cron,channels,enabled,ownerId,ownerName,version,nextAt,lastAt,lastState,error,failureMessage` 等。

`POST /v1/schedules` 创建成功返回 `201` 和 `{id,version,nextAt}`。字段如下。

| 字段 | 约定 |
| --- | --- |
| `cron` | 北京时间的五段数字表达式，依次为分、时、日、月、星期，星期日用 0 或 7，最长 120 字。每天十点为 `0 10 * * *` |
| `goal` | 要提交的完整需求，非空，最多 20000 字 |
| `channels` | `["email"]`、`["feishu"]` 或两者同时选择，去重 |
| `enabled` | 布尔值，默认 `true` |
| `ownerId` | 个人创建时省略。管理员代建必须填 `owners` 中有效的个人身份 ID，保存后不能更换 |

修改使用 `POST /v1/schedules/{id}`，携带当前 `version` 和需要变更的字段。冲突返回 `409`，刷新后再让用户确认。本例会实际启用计划。暂停时把 `enabled` 改为 `false`，再次提交前重新获取版本。

```bash
ver=$(mg "$URL" | jq -er --arg id "$ID" '.items[] | select(.id==$id) | .version')
mg "$URL/$ID" -H 'Content-Type: application/json' \
  -d "$(jq -n --argjson v "$ver" '{version:$v,enabled:true}')"
mg "$URL/$ID/runs" | jq '{items,more}'
```

## 怎样判断没开单、没做完还是没送到

`GET /v1/schedules/{id}/runs` 按时间倒序返回 `{items,more}`，每页 20 条。若 `more` 为真，将末条 `dueAt` 作为 URL 编码后的 `before` 查询参数读取下一页。每条都保存当时的 `goal` 和 `channels`。

| 观察到什么 | 先查什么 |
| --- | --- |
| `taskId` 为空 | 比较应执行时间 `dueAt` 和实际开始时间 `startedAt`，读 `error`，核对令牌有效性和绑定 |
| 已有 `taskId` | 查 `state, failureMessage, taskUpdatedAt` 和 [工单详情](api.md)。计划来源为 `scheduled`，模式为 `fully_autonomous`，验收为 `platform_auto` |
| 工单成功却没收到 | 分别看 `email` 和 `feishu`。发送失败不会回滚工单。`sent` 只表示渠道已接收。回执不明时先核对收件箱 |
| 停机期间错过几次 | 恢复后合并补开一次。暂停只影响后续调度，已发出的工单继续执行 |

仅部分渠道仍有效时中台可以继续开单并发往有效渠道。执行时重新绑定的新账号不会收到旧任务结果。个人用户只管理自己的计划，管理员可查看和编辑全部计划。

[计划控制器](https://github.com/frogchou/qizhi_mg/blob/03e4330/apps/control-plane/src/schedules/controller.ts) · [邮件接入](https://github.com/frogchou/qizhi_mg/blob/03e4330/docs/runbooks/email-intake.md) · [飞书接入](https://github.com/frogchou/qizhi_mg/blob/03e4330/docs/runbooks/feishu-intake.md)
