# 从 Skill 到工厂审核

假设你手里有一本《报价核对办法》。把它装进智能体，相当于把这本手册和配套的工具放进同一个工作袋。以后每张工单再放入当周的报价表。两种文件分别通过“项目资料”和“试跑附件”上传。

下面用 Bash、curl 和 jq 开发一个报价核对员。所有命令在同一个终端按顺序执行。先按[安装与连接](install.md)配置 `STUDIO_URL` 和 `STUDIO_API_KEY`，选择可用于开发验证的装配服务。创建项目会写入数据，对话和生成会调用模型，试跑会在中台创建工单。每个阶段都可以单独停下核对。

## 建立项目

```bash
: "${STUDIO_URL:?请设置装配平台根地址}"
: "${STUDIO_API_KEY:?请设置装配平台专用密钥}"
BASE="${STUDIO_URL%/}/v1/assembly"
api() {
  curl --fail-with-body -sS -H "Authorization: Bearer $STUDIO_API_KEY" "$@"
}
post() {
  api -H 'Content-Type: application/json' --data-binary "$2" "$BASE/$1"
}
new_id() {
  python3 -c 'import uuid; print(uuid.uuid4())'
}
api "$BASE/health"
api "$BASE/contract" | jq '.options.resourceCatalogStatus'
ID="quote-$(new_id)"
PROJECT=$(post agents "$(jq -nc --arg id "$ID" \
  '{agentId:$id,displayName:"每周报价核对员",version:"1.0.0"}')")
REV=$(jq -er '.revision' <<<"$PROJECT")
printf '项目 %s，修订号 %s\n' "$ID" "$REV"
```

请记下 `ID`。若建项目时连接中断，先查 `GET /agents/{id}`。如果已经创建，可直接继续使用该项目。重新运行整个代码块会分配新的标识。

## 上传一份工作方法

下面两种方式任选一种。刚开始可以直接用示例文本。

```bash
DOCS=$(post "agents/$ID/workspace" "$(jq -nc --argjson rev "$REV" \
  '{revision:$rev,files:[{path:"报价核对办法.md",content:"只统计已成交，按币种分别加总。金额为空或单号重复的行全部移入待核对清单，列出行号和原因。"}]}')")
REV=$(jq -er '.revision' <<<"$DOCS")
jq '{files:[.files[].path],skipped}' <<<"$DOCS"
```

如果手里已有 Skill ZIP，把其中的说明和脚本一起上传。这里的 `quote-skill.zip` 是你准备的文件。核对 `SKILL.md` 及其引用的脚本、模板和相对路径，确保执行节点有相应解释器与依赖。

```bash
DOCS=$(api -H 'Content-Type: application/zip' --data-binary @quote-skill.zip \
  "$BASE/agents/$ID/workspace-zip?revision=$REV")
REV=$(jq -er '.revision' <<<"$DOCS")
jq '{files:[.files[]|{path,bytes,binary,sensitive}],skipped}' <<<"$DOCS"
```

桌面可用「上传智能体资料」完成这一步。「导入候选包」用于已经由栖知生成、带有封包摘要的完整智能体包。原始 Skill ZIP 应走资料上传。

若需要内置公开 GitHub Skill，可以在对话里明确给出唯一的 HTTPS 仓库根地址、要求导入和保留的做法。装配服务从默认分支读取公开归档。导入前先检查仓库内容，需复现指定版本时上传核对过的 ZIP。装配平台会保存资料原件，部分文本在预览中隐藏，授权下载候选包的人仍可能读到这些原件。

## 发消息，等草稿就绪

服务先返回操作编号。下面的函数每两秒查询一次，最多查 150 次。查询到期时保留原 `operationId`，可稍后继续查询。轮询超时不会停止服务端作业。

```bash
wait_op() {
  local op="$1" result state tick
  for ((tick=0; tick<150; tick++)); do
    result=$(api "$BASE/operations/$op") || return 1
    state=$(jq -er '.state' <<<"$result") || return 1
    case "$state" in
      completed) printf '%s\n' "$result"; return 0 ;;
      failed) jq -r '.message' <<<"$result" >&2; return 1 ;;
      queued|running) sleep 2 ;;
      *) printf '未知状态 %s\n' "$state" >&2; return 1 ;;
    esac
  done
  printf '请稍后继续查询 %s\n' "$op" >&2
  return 2
}
MESSAGE='按已上传的核对办法处理工单里的报价表。只算已成交，按币种分别加总，重复单号整组移入待核对清单。交付中文摘要和 CSV 明细，保留来源行号。请整理成装配草稿。'
CHAT_BODY=$(jq -nc --arg message "$MESSAGE" --arg rid "$(new_id)" \
  --argjson rev "$REV" '{message:$message,requestId:$rid,revision:$rev}')
CHAT=$(post "agents/$ID/messages" "$CHAT_BODY")
CHAT_OP=$(jq -er '.operationId' <<<"$CHAT")
wait_op "$CHAT_OP"
DETAIL=$(api "$BASE/agents/$ID")
jq '{revision,draft,lastMessage:.messages[-1]}' <<<"$DETAIL"
```

如果第一次发送后连接中断，用相同的 `CHAT_BODY` 重发，取回同一个操作。回答新问题时，改用新消息、新请求编号和详情返回的最新修订号。

收到 `clarification` 时，把助手的问题显示给使用者。收到 `partial` 时，先查看 `draft.pendingRequirement` 和最后一条消息。若草稿已过期，重新读详情并对照最新修改。只有 `draft.canGenerate` 为真，且使用者确认了职责、步骤和验收要求，才进入下一步。

## 生成候选，核对封包

```bash
generate_reviewed() {
  local rev
  rev=$(jq -er 'select(.draft.canGenerate == true) | .revision' <<<"$DETAIL") || return 1
  GEN_BODY=$(jq -nc --arg requestId "$(new_id)" --argjson revision "$rev" \
    '{requestId:$requestId,revision:$revision}') || return 1
  GEN=$(post "agents/$ID/generate" "$GEN_BODY") || return 1
  GEN_OP=$(jq -er '.operationId' <<<"$GEN") || return 1
  RESULT=$(wait_op "$GEN_OP") || return 1
  DIGEST=$(jq -er '.packageDigest | select(test("^[0-9a-f]{64}$"))' <<<"$RESULT") || return 1
  api "$BASE/agents/$ID/candidates/$DIGEST/files" | jq '.files[] | {index,path,bytes}'
}
generate_reviewed
```

确认包里的业务逻辑和所需资源齐全。取 `GET /agents/{id}` 的 `versions[]`，按完整 `packageDigest` 匹配这次生成的版本。若想查看文件正文，使用文件清单的 `index` 访问[文件读取接口](api.md)。需要下载时，将下方 ZIP 存在可信目录，使用唯一文件名。

```bash
api "$BASE/agents/$ID/candidates/$DIGEST/archive" -o "$ID-$DIGEST.zip"
```

## 可选，带一份样例试跑

桌面端可以直接将候选送审。如果工作台需要先检查业务结果，用以下接口发一次独立试跑。示例从标准输入上传 CSV，不会覆盖已有本地文件。

```bash
UP=$(printf '单号,状态,币种,金额\nQ01,已成交,CNY,100\nQ02,跟进中,CNY,200\n' | \
  api -F 'file=@-;filename=quote.csv;type=text/csv' "$BASE/uploads")
INPUT=$(jq -er '.upload.id' <<<"$UP")
TRIAL_BODY=$(jq -nc --arg digest "$DIGEST" --arg rid "$(new_id)" --arg input "$INPUT" \
  '{packageDigest:$digest,requestId:$rid,goal:"汇总附件中的报价并交付明细。",trialMode:"standalone",inputIds:[$input]}')
TRIAL=$(post "agents/$ID/trials" "$TRIAL_BODY")
TID=$(jq -er '.trialId' <<<"$TRIAL")
api "$BASE/trials/$TID" | jq '{state,readyForPromotion,run}'
api "$BASE/trials/$TID/task" | jq '{state:.task.state,interactions,artifacts}'
```

稍后重复最后两条查询。遇到 `awaiting_user_input`，先读取待答问题，根据问题给出的结构收集真实答复。若工单到了 `awaiting_review`，看工单交付并逐项核对。这个例子的汇总应为人民币 100 元，明细能说明第二行报价为何不计入。

获明确认可后，再提交当前验收轮次。将 `feedback` 换成实际检查意见。请求前先检查运行中的候选摘要，防止把别的版本标成已通过。

```bash
REVIEW=$(api "$BASE/trials/$TID")
if jq -e --arg d "$DIGEST" \
  '.state=="awaiting_review" and .run.packageDigest==$d and (.run.reviewId|type=="string")' \
  <<<"$REVIEW" >/dev/null; then
  ACCEPT_BODY=$(jq -c '{reviewId:.run.reviewId,feedback:"已核对，仅 Q01 计入，明细符合要求。"}' <<<"$REVIEW")
  post "trials/$TID/accept" "$ACCEPT_BODY" | jq '{state,readyForPromotion}'
fi
```

## 送审并查看正式状态

选择一种提审依据。主动提交人工审核时，使用已选候选摘要。即使没有试跑，工厂也能登记测试情况，交给审核人员判断。

```bash
RELEASE_BODY=$(jq -nc --arg d "$DIGEST" '{submissionMode:"manual_review",packageDigest:$d}')
```

已有已认可的试跑且 `readyForPromotion=true` 时，也可以改用这一份请求体。平台会读取该试跑保存的签名回执。

```bash
RELEASE_BODY=$(jq -nc --arg t "$TID" '{trialId:$t}')
```

操作员确定要送审后执行一次。保留返回的版本、摘要和状态。

```bash
RELEASE=$(post "agents/$ID/releases" "$RELEASE_BODY")
VERSION=$(jq -er --arg d "$DIGEST" 'select(.packageDigest==$d) | .version' <<<"$RELEASE")
api "$BASE/agents/$ID/releases/$VERSION" | jq '{agentId,version,packageDigest,status}'
```

首次登记通常进入 `pending_review`。工厂审核、节点自检通过后才会变为 `ready`。如状态为 `ready`，再到智能工厂的能力目录确认当前用户和工单可用的范围。有了新版本，仍要用包摘要匹配正确的交付记录。
