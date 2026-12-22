# 查知识库，给出原文依据

同事问“出差回来的车票，最晚哪天交？”你希望看到公司的原话和出处。把知识库想成资料室。管理员接入资料室，给你的门卡开通能看的书架。工作台可以先查哪本制度提过“车票”，再翻到对应段落，把原话放在答案旁边。

## 先在控制台试一次

用个人 Token 登录中台，在「知识库」中核对可见的数据集。一个系统可以管好几个数据集，例如“行政制度”和“产品手册”。选一个与问题相关的数据集，确认里面有可用文档。

只要找原文，可以直接调用检索接口。想要一份解释或对照表，可以[发起工单](api.md)，指定允许使用的数据集，并把“给出制度名称、原文和适用范围，没查到就说明”写进目标。检索到的内容是参考材料，不能替用户批准操作。

## 从书架找到段落

命令沿用[工单 API](api.md)中的 Bash 变量 `BASE` 和函数 `mg`，需要 `jq`。所有查询均以个人 Bearer Token 调用，使用 `POST /v1/knowledge/{tool}`，请求体为 JSON，成功返回 `200`。查目录时也传一个对象，最小是 `{}`。

```bash
kb() {
  mg "$BASE/v1/knowledge/$1" -H 'Content-Type: application/json' -d "$2"
}
kb knowledge_systems_list '{}'
kb knowledge_datasets_list '{"keyword":"制度","page":1,"pageSize":10}' |
  jq '.items[] | {id,name,systemId,documentCount}'
```

由用户选择一个返回的 `id`。非主系统的 ID 可能长成 `office:rules`，保留完整字符串。下面从该库查询“出差车票报销期限”。

```bash
read -rp '所选数据集 ID ' DS
hits=$(kb knowledge_search "$(jq -n --arg ds "$DS" '{
  datasetId:$ds,query:"出差车票报销期限",pageSize:5
}')")
jq '.items[] | {title,text,documentId,chunkId,nextOffset}' <<<"$hits"
```

响应示例使用虚构的公司制度。`items` 为空时先检查选库、关键字和文档解析状态，界面明确提示“暂未找到相关原文”。

```json
{
  "items":[{
    "systemId":"office","datasetId":"office:rules","datasetName":"行政制度",
    "documentId":"travel-2026","chunkId":"travel-12","title":"差旅报销办法",
    "text":"出差人员应在返程后五个工作日内提交车票。","nextOffset":null
  }],
  "page":1,"total":1,"nextPage":null
}
```

点击“看上下文”时，用选中的 `datasetId` 和 `documentId` 阅读文档。下面以首条为例。

```bash
if jq -e '.items | length > 0' <<<"$hits" >/dev/null; then
  selected=$(jq -c '.items[0] | {datasetId,documentId,page:1,pageSize:5}' <<<"$hits")
  kb knowledge_document_read "$selected" | jq '{items,nextPage}'
fi
```

## 五个查询接口

表中名称直接接到 `/v1/knowledge/` 后面。仅传接口列出的参数和通用分页字段。未知字段会触发校验错误。

| tool | 请求体中的业务字段 | `items[]` 主要字段 |
| --- | --- | --- |
| `knowledge_systems_list` | 无 | `id, name, provider, status, count` |
| `knowledge_datasets_list` | 可选 `systemId`、`keyword`（至多 120 字，匹配名称或说明） | `id, name, systemId, description, documentCount, chunkCount, configured` |
| `knowledge_documents_list` | 必填 `datasetId` | `id, name, chunkCount, datasetId, datasetName, systemId` |
| `knowledge_search` | 必填 `datasetId` 和非空 `query`（最多 2000 字） | `systemId, datasetId, datasetName, documentId, chunkId, title, text, nextOffset`，可能含 `score` |
| `knowledge_document_read` | 必填 `datasetId, documentId`，可选 `offset`，从 0 开始 | 文档片段，按 `chunkId` 定位原文 |

标识符使用 1 到 160 个英文字母、数字、下划线、短横线、点或冒号。每次检索只传一个库。跨库检索时，对用户选中的库分别调用并保留各自的出处。

**分页和长段落分开处理。**

1. `page` 为 1 到 10000，默认 1。`pageSize` 为 1 到 20，默认 5。返回 `{items,page,total,nextPage}`。`total` 可以是 `null`，用 `nextPage` 判断是否还有下一页。
2. 单个片段一次最多返回 `floor(12000 / pageSize)` 个 UTF-16 编码单元。`nextOffset` 有值表示这个片段还没读完。
3. 阅读接口续读时，保持文档、页码和每页条数相同，把该片段的 `nextOffset` 原样传作 `offset`，从返回页中找相同 `chunkId` 拼接，直到它的 `nextOffset` 为空。搜索接口不接收 `offset`，长命中请先在阅读接口按页定位同一片段。

出处至少保存 `datasetId, documentId, chunkId, title` 和引用文字。每次打开详情用当前用户的权限重查。`403` 表示没有访问权限，`503` 表示当前知识服务不可用。多系统查询时，部分系统不可用也可能只拿到部分结果。

## 管理员如何接入企业资料

知识系统配置和个人授权分开管理。当前提供 `ragflow` 适配器。先准备好已处理文档的数据集、服务地址和服务端密钥。业务工作台只需要个人令牌。

| 操作 | 请求 |
| --- | --- |
| 查看接入情况 | `GET /v1/factory/knowledge-systems`，读取 `providers, version, tools, systems` |
| 测试或保存连接 | `POST /v1/factory/knowledge-systems`，提交 `action` 为 `test` 或 `save`，以及 `id, name, provider, baseUrl, apiKey`。测试成功可读 `count` |
| 刷新、启用、停用 | 向同一路径 POST `{"action":"refresh"}`，或以 `enable`、`disable` 搭配 `id` |
| 发放个人权限 | `POST /v1/tokens` 创建个人令牌，或 `PUT /v1/tokens/{id}` 提交完整配置更新权限 |

新增系统的 `id` 以小写字母开头，其余允许小写字母、数字、下划线和短横线，总长不超过 31，避开保留名 `primary` 和 `system`。将管理端查询到的真实数据集 ID 写入授权列表。下面是创建个人令牌的示意请求体。

```json
{
  "role":"user","name":"项目助理","purpose":"核对行政制度",
  "enabled":true,"expiresAt":null,"datasetIds":["office:rules"]
}
```

创建返回 `token` 和仅在签发时提供的 `secret`。安全交给本人后，用新身份请求 `GET /v1/session` 核对 `datasetIds`，再跑一遍目录和检索。工单若只需一个库，可传 `authorizedDatasetIds:["office:rules"]` 缩小本次范围。

[请求参数定义](https://github.com/frogchou/qizhi_mg/blob/03e4330/packages/agent-protocol/src/knowledge-tools.ts) · [知识库实现](https://github.com/frogchou/qizhi_mg/blob/03e4330/apps/control-plane/src/knowledge/hub.ts)
