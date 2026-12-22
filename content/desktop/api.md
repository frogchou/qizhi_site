# 桌面开发接口

如果你想开一个新网页，让用户上传资料、提交工单、查看结果，请从 [第三方 API 网关](../api/gateway.md) 开始。在扩展栖知桌面本身、需要访问系统文件选择器或资料筐时，使用本页的桌面接口。

本文对应桌面端 **0.1.52** 的 React、TypeScript 和 Rust 代码。桌面窗口使用 Tauri 的进程间通信（IPC）向本机程序发命令。只有包含这些 Rust 命令的程序才能执行它们，浏览器里的 `fetch` 无法直接调用 `basket_list`。

## 在源码中运行示例

准备 Node.js 22 的较新补丁版或 Node.js 24、pnpm 11.7.0、稳定版 Rust 及对应平台的 Tauri 构建环境。Windows 还需要 MSVC、Windows SDK、WebView2，macOS 需要 Xcode 命令行工具。

```sh
git clone https://github.com/frogchou/qizhi.git
cd qizhi
git switch -c training-desk c4ddf6764d8491e619ed00284018d2d29cc543df
pnpm install --frozen-lockfile
pnpm --filter @qizhi/desktop tauri dev
```

下面每段 TypeScript 示例都可以放到 `apps/desktop/src/` 下独立的 `.ts` 文件中，在 React 组件里导入函数。先在桌面窗口设置好扫描范围和相应服务。纯前端预览可用于检查布局，本机文件与系统凭据流程请在 Tauri 窗口中验证。

| 使用场景 | 在 `apps/desktop/src` 下的入口 | 调用方式 |
| --- | --- | --- |
| 查询近期文件、资料筐、知识库、本机 Codex | `lib/tauri.ts` | 导入 `tauriCommands`，或从组件接收 `QizhiCommands` 以便替换为测试实现 |
| 实时工厂 | `features/factory/factory-client.ts` | `factoryApi.get`、`post`、`patch` 和专用上传下载方法 |
| 智能体装配 | `features/factory/studio-client.ts` | `studioRequest({ operation, ... })` 和批量上传方法 |

## 第一步，查询文件并加入资料筐

把 `loadReports()` 的返回值放进页面状态。渲染列表后只把用户勾选的行交给 `collectReports`。本例对文件和目录分别取编号。

```ts
import { tauriCommands, type WorkspaceEntry } from "./lib/tauri";

export async function loadReports() {
  const query = tauriCommands.queryTodayWorkspace;
  if (!query) throw new Error("当前运行环境缺少本机文件服务");
  return query({
    scope: "today",
    days: null,
    category: "documents",
    search: "*周报*",
    sort: "timeDesc",
  });
}

export async function collectReports(queryId: string, rows: WorkspaceEntry[]) {
  const add = tauriCommands.addToBasket;
  if (!add) throw new Error("当前运行环境缺少资料筐");
  const fileIds = rows.flatMap(row =>
    row.kind === "file" && row.fileId !== null ? [row.fileId] : []
  );
  const directoryIds = rows.filter(row => row.kind === "directory")
    .map(row => row.id);
  if (!fileIds.length && !directoryIds.length) throw new Error("请先选资料");
  return add({ kind: "today", queryId, fileIds, directoryIds });
}
```

命令名称与下表的参数对象可用于 `invoke`。例如 `tauriCommands.queryTodayWorkspace(input)` 封装的是 `invoke("query_today_workspace", { input })`。大括号中的字段大小写和嵌套层级都要保留。

| 命令 | 参数对象 | 返回与处理 |
| --- | --- | --- |
| `list_scan_rules` | 无 | `allowedRoots`、`customExclusions`、`lockedExclusions`、`fileCategories`、`directoryGroupThreshold` |
| `query_today_workspace` | `{ input: { scope, days, category, search, sort } }` | `{ queryId, entries, totalFileCount, nextCursor }`。目录行用字符串 `id`，文件用数字 `fileId`。 |
| `expand_today_workspace` | `{ queryId, directoryId, cursor }` | 同一查询的一页。根目录用 `null`，展开子目录从 `cursor: 0` 开始。后续使用返回的数字 `nextCursor`，到 `null` 结束。 |
| `resolve_today_workspace_selection` | `{ input: { queryId, fileIds, directoryIds } }` | 返回 `{ fileIds, fileCount, batchCount }`，用于核对目录展开后的选中范围。 |
| `basket_add` | `{ source: { kind, queryId, fileIds, directoryIds } }` | 逐项返回 `{ key, displayName, status, item, error }`。分别显示 `added`、`existing` 和 `failed`，成功项的 `item.id` 可供后续上传。 |
| `basket_list`、`basket_pick_local` | 无 | 前者返回已有快照数组，后者打开系统文件选择器并逐项返回添加结果。 |
| `basket_remove` | `{ itemIds: string[] }` | 成功后重新读取清单，清理本表单中已失效的选中项。 |

查询今日用 `scope: "today", days: null`。查询过去五天用 `scope: "recent", days: 5`，此时加入资料筐也要改用 `kind: "recent"`。分类可选 `all`、`documents`、`sourceCode`、`images`。排序可选 `nameAsc`、`nameDesc`、`timeAsc`、`timeDesc`、`typeAsc`、`typeDesc`。搜索、切换日期或重新查询后重置选择，旧的 `queryId` 与新列表不能混用。

macOS 还支持 `search_local_files`，传 `{ input: { query, cursor: null } }`，得到 `{ files, nextCursor, coverage }`。下一页使用字符串游标。打开文件用 `act_on_search_result` 和 `{ recordKey, action: "open" }`。0.1.52 在其他系统会返回设备不支持的错误。

## 第二步，把资料交给工厂

下面这段代码用于栖知桌面的真实工厂模式。调用 `submitReport` 会创建真实工单，应当绑定到用户的单次提交操作，并在请求期间禁用重复点击。

```ts
import { factoryApi, getFactorySettings } from "./features/factory/factory-client";
import type { TaskDetail } from "./features/factory/factory-model";

export async function submitReport(itemId: string) {
  const config = await getFactorySettings();
  if (config.mode !== "live" || !config.hasToken) {
    throw new Error("请先连接并保存实时工厂");
  }
  const session = await factoryApi.get<{ role: string }>("/v1/session");
  if (!["user", "admin"].includes(session.role)) {
    throw new Error("请检查当前工厂账号");
  }
  const upload = await factoryApi.uploadBasket(itemId);
  if (!upload.id || !(Date.parse(upload.expiresAt) > Date.now())) {
    throw new Error("附件暂存已失效，请重新上传");
  }
  const order = await factoryApi.post<{ taskId: string; state: string }>(
    "/v1/tasks",
    {
      goal: "核对培训人数、反馈表数量，列出待办事项并注明出处。",
      sourceSystem: "qizhi_desktop",
      acceptanceMode: "human_review",
      inputIds: [upload.id],
    }
  );
  if (!order.taskId) throw new Error("请先查需求列表，核实是否已下单");
  return order;
}

export function loadOrder(taskId: string, signal?: AbortSignal) {
  return factoryApi.get<TaskDetail>(
    `/v1/tasks/${encodeURIComponent(taskId)}`, signal
  );
}

export async function saveResult(detail: TaskDetail, artifactId: string) {
  const file = detail.artifacts.find(row => row.id === artifactId);
  if (!file || !detail.delivery?.artifactIds.includes(artifactId)) {
    throw new Error("请从本轮正式成果中选择文件");
  }
  return factoryApi.download(detail.task.id, file.id, file.fileName);
}
```

这段调用依次使用三个不同编号。资料筐的 `itemId` 指向本机快照，暂存回执的 `id` 写入工单 `inputIds`，创建结果的 `taskId` 才能查询工单。请保持三者分开。提交超时或未收到工单号时先核对需求列表，避免自动重新下单。

### 连接与权限

`factory_get_settings` 返回 `{ mode: "demo" | "live", endpoint: string, hasToken: boolean }`。测试和保存分别调用 `factory_test_connection`、`factory_save_settings`，传 `{ input: { mode, endpoint, token } }`。测试只验证连接，保存后数据请求才会使用新配置。读取设置时只能得到是否已保存令牌。

`factory_request` 向已配置的中台控制面发送允许的请求，参数为 `{ method, path, body?, idempotencyKey?, requestId? }`。前端和 Rust 都会校验方法和相对路径。可取消的 GET 使用 UUID 作为 `requestId`，调用 `factory_cancel_read({ requestId })` 结束本次读取。取消读取只影响查询，工单会继续执行。

从 `/v1/session` 读取角色和 `supportsFullyAutonomous`。普通工单可设 `acceptanceMode` 为 `human_review` 或 `platform_auto`。只有服务端明确支持时才提供完全自主选项，同时发送 `acceptanceMode: "platform_auto"` 和 `executionMode: "fully_autonomous"`。用户明确指定资源时再提交 `authorizedCapabilities`、`authorizedDatasetIds`、`authorizedMcpTools`。

### 从状态决定下一步

| 从工单详情读取 | 工作台应如何响应 |
| --- | --- |
| `task.state`、`task.updated_at` | 进入页面加载一次。前台可见时定期刷新或随变更刷新，切换工单后取消旧请求。断线时标出数据可能过期并暂停写操作。 |
| `interactions[]` 的 `state: "pending"` | 用 `title`、`prompt`、`responseSchema` 生成表单。缺少 schema 时读取 `GET /v1/tasks/{taskId}/interactions/{id}`。校验必填项和类型后向该路径下的 `/respond` POST `{ response, inputIds? }`。同一份答复重试时复用 `idempotencyKey`。 |
| `task.state === "awaiting_review"` | 核实当前轮次尚无决定且允许人工验收。由用户确认后向 `POST /v1/tasks/{taskId}/review` 发送 `{ decision: "accept", reviewId }`，从当前验收记录取 `reviewId`。 |
| `delivery.answers[]` | 展示当前修订的 `title`、`body`，按 `format` 区分 `markdown` 和 `text`。允许纯文字交付。 |
| `delivery.artifactIds`、`artifacts[]` | 用编号关联文件名、类型、大小和 SHA-256。把 `supportingArtifactIds` 和 `previousArtifactIds` 与本轮成果分开展示。用户取消桌面保存对话框时，下载返回 `null`。 |
| `attempts`、`events`、`task.autonomy_failure_message` | 失败时展示可说明原因的执行记录或自主模式结束原因，保留工单号供复查。 |

上表的验收示例针对由桌面发起的独立工单。渠道工单还要核对修订号和交付目标。给已有事务下单时使用 `POST /v1/transactions/{id}/tasks`，携带当前事务的 `version`，通过 `factoryApi.post(path, body, { idempotencyKey })` 为本次提交提供稳定的 UUID。遇到版本变化时重新读取事务，待用户核对成员范围后再提交。

## 扩展知识库和本机 Codex

这两类调用都包含过程事件。使用 `tauriCommands` 封装时，直接传回调函数。自己封装 `invoke` 时，先通过 `@tauri-apps/api/core` 构造 `Channel`，设置 `onmessage`，再把它作为 `onEvent` 传入。

| 命令 | 输入和结果 |
| --- | --- |
| `list_ragflow_datasets`、`list_ragflow_agents` | 无参数，分别返回含 `id`、`name`、`description` 的数组。 |
| `query_ragflow_knowledge` | `{ input: { question, datasetIds, agentIds, agentSessions? }, onEvent }`。返回 `chunks`、`agentResults`、可选的 `retrievalError` 及 `selectionToken`。按 `agentId` 分开处理 `agentDelta`、`agentReferences` 和 `agentFailed`。 |
| `basket_add` | 添加知识片段用 `{ source: { kind: "ragflowChunks", selectionToken, chunks: [{ datasetId, documentId, chunkId }] } }`。其中 `chunkId` 来自本次结果的 `chunk.id`，选择令牌也必须来自本次结果。 |
| `create_codex_project`、`create_codex_conversation` | 依次传 `{ input: { name, goal? } }` 和 `{ input: { projectId, title } }`，保存返回对象各自的 `id`。已有项目可先用 `list_codex_projects` 和 `list_codex_conversations`。 |
| `basket_attach_codex` | 传顶层字段 `{ itemIds, projectId, conversationId, requestId }`，取回 `handoffId`。记录此次请求的 UUID，重试时复用。 |
| `start_codex_turn` | 传 `{ input: { projectId, conversationId, prompt, handoffIds, model?, reasoningEffort? }, onEvent }`。返回 `localTurnId`、`codexTurnId`、`threadId`。按 `localTurnId` 合并 `messageDelta`，收到 `completed` 时核实 `status`、`error` 和 `artifacts`。 |
| `resolve_codex_approval` | 收到 `approvalRequested` 时展示 `actionType` 和 `targetSummary`，根据用户选择提交 `{ requestId, decision }`。决定可取 `accept`、`acceptForSession`、`decline`、`cancel`。 |
| `interrupt_codex_turn` | 传 `{ projectId }` 请求中断。收到结束事件后更新输入区和文件列表。 |

## 接入装配项目

桌面另存一组连接设置。用 `assembly_get_settings` 读取，用 `assembly_test_connection` 验证，再用 `assembly_save_settings` 保存。字段结构与工厂相同，凭据用装配平台专用密钥。健康检查要求服务返回 `status: "ok"`、`service: "qizhi-assembly-platform"` 和 `apiVersion: 1`。

```ts
import { studioRequest, type StudioAgentDetail } from "./features/factory/studio-client";

export async function readDraft(agentId: string) {
  const project = await studioRequest<StudioAgentDetail>({
    operation: "agentDetail",
    id: agentId,
  });
  return {
    revision: project.revision,
    state: project.draft.state,
    canGenerate: project.draft.canGenerate,
    question: project.draft.question,
  };
}
```

`studioRequest` 调用 `assembly_request`，参数为 `{ input: { operation, id?, version?, interactionId?, basePackageDigest?, fileIndex?, page?, body? } }`。GET 操作省略 `body`，POST 与 PATCH 传 JSON 对象。标识的含义随操作变化。

| 操作 | 标识 | 典型用途 |
| --- | --- | --- |
| `list`、`contract` | 无 | 列出项目或发现当前环境支持的装配能力 |
| `agentDetail`、`message`、`editDraft`、`generate` | 智能体 ID | 查询与修订草稿，依据 `canGenerate` 启用生成按钮 |
| `operationDetail` | 操作 ID | 查询长任务的进度和结果 |
| `trialDetail`、`task`、`respond` | 试跑 ID | 查询试跑或处理追问，回答时另传 `interactionId` |
| `releaseDetail` | 智能体 ID + `version` | 查看指定版本提交审核后的状态 |

大批量资料使用 `uploadStudioBatch(agentId, revision, files)`，桌面按 4 MiB 传输块发送。上传成功后重新读取草稿及修订号。完整请求体和服务端契约见 [装配平台 HTTP API](../studio/api.md)。

## 验证工作台

1. 从「今日」选一份测试文档，两次加入资料筐，核对已加入与已有条目提示。切换查询后避免沿用先前文件选择。
2. 用测试账号上传快照，确认下单后呈现工单号。分别验证返回纯文字和含文件的工单，取消保存时不得显示“已下载”。
3. 切换到其他工单或断开连接，核对过期响应不会覆盖新页面，连接恢复后能刷新到新状态。
4. 从仓库根执行静态检查与客户端测试。

```sh
pnpm --filter @qizhi/desktop check
pnpm --filter @qizhi/desktop exec vitest run
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
```

核对版本时可查 [TypeScript 命令及返回类型](https://github.com/frogchou/qizhi/blob/c4ddf6764d8491e619ed00284018d2d29cc543df/apps/desktop/src/lib/tauri.ts)、[Rust 实际注册表](https://github.com/frogchou/qizhi/blob/c4ddf6764d8491e619ed00284018d2d29cc543df/apps/desktop/src-tauri/src/lib.rs)、[工厂客户端](https://github.com/frogchou/qizhi/blob/c4ddf6764d8491e619ed00284018d2d29cc543df/apps/desktop/src/features/factory/factory-client.ts) 和 [装配路由映射](https://github.com/frogchou/qizhi/blob/c4ddf6764d8491e619ed00284018d2d29cc543df/apps/desktop/src-tauri/src/factory/studio.rs)。
