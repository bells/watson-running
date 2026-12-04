# RunAgent v1 契约

版本化 Chat、训练统计和复盘使用同一组路径。启用公开访问后，访客省略 Authorization；站主发送服务端颁发的 Bearer 令牌。Agent 部分描述协议草案。目录中的 JSON Schema 和合成 fixtures 用于契约测试。

## 运行建议与依据

`POST /api/v1/chat` 接收可选的 `context`，`POST /api/v1/training/stats` 接收可选的 `adviceContext`。城市和当地计划开跑时间提供天气查询上下文，训练查询还可提供目标。服务端在可用时返回 `evidence.knowledge` 和 `evidence.weather`。训练统计可另外返回纯文本 `advice`。

复盘 POST 按活动 ID 生成报告。可选 `adviceContext` 可附上当次请求的天气，响应中顶层 `weather` 只用于当前浏览器展示。报告里的 `knowledge` 可随同已保存的报告由 GET 返回。

## 聊天历史

访客可在 `POST /api/v1/chat` 的 JSON 中附上 `history`。数组按时间升序交替存放 `{"role":"user","content":"…"}` 和 `{"role":"assistant","content":"…"}`，最多四对，每条最多 750 UTF-8 字节。后端校验完整配对、角色及字节长度。

以下接口要求站主 Bearer 令牌，响应带 `Cache-Control: no-store`。会话 ID 和客户端轮次 ID 使用小写 UUID。旧版 `POST /api/v1/chat` 不带历史的请求继续可用。

| 接口                                    | 响应或请求                                                                                                                 |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/conversations`             | 按最近活动返回 `[{id,title,updatedAt}]`，时间为 Unix 毫秒                                                                  |
| `GET /api/v1/conversations/{id}`        | 返回按时间排列的 `[{id,question,answer,evidence?}]`                                                                        |
| `POST /api/v1/conversations/{id}/turns` | 请求 `{clientTurnId,create,message,context?}`，返回已保存轮次。首轮用 `create:true`，后续用 `false`。同一轮次重试沿用其 ID |
| `DELETE /api/v1/conversations/{id}`     | 返回 `204`。后续读取或续聊返回 `404`                                                                                       |

## 训练统计

`POST /api/v1/training/stats` 接收 `training-request.schema.json` 中的两种请求。响应符合 `training-response.schema.json`，带 `requestId` 和 `Cache-Control: no-store`。

- `SUMMARY` 接收 ISO 起止日期。包含首尾，最多 366 天。空区间返回零跑次、零距离、零时长与空配速。配速是总移动秒数除以总公里数后四舍五入。
- `PERSONAL_BEST` 接收 `FIVE_K`、`TEN_K`、`HALF_MARATHON` 或 `MARATHON`。结果是整场活动的估算值，`approximate` 为 `true`。找不到符合条件的活动时 `result` 为 `null`。
- `dataThrough` 表示快照中最近活动日期。兼容的旧数据或空快照可能返回 `null`。
- 无效输入返回 `400 INVALID_REQUEST`，无效令牌返回 `401 UNAUTHORIZED`，快照或 MCP 数据不可用返回 `503 TRAINING_DATA_UNAVAILABLE`。服务端错误消息由客户端映射为固定提示。

## 字段与接口差异

| 拟议接口/字段                               | 约束                                                     | 当前接口与差异                                                                                                                                  |
| ------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/chat` 的 `message`            | 非空白，最多 4000 Unicode 字符；仅当前问题，无活动上下文 | `/api/chat` 同名字段；Java `@Size` 与当前 TS `.length` 计 UTF-16 单元，草案 schema 计 Unicode 字符，后端采纳前需统一字符计数规则                |
| Chat `content`                              | 非空文本，不可信 Markdown                                | 当前 `{content}`，无显式回答来源证明                                                                                                            |
| Chat `requestId`                            | 服务端生成，1–100 个字母/数字/`_`/`-`                    | 当前 Chat 响应没有 ID                                                                                                                           |
| `POST /api/v1/agent` 的 `conversationId`    | 可省略，不接受 null；若提供，1–100 个上述字符            | 当前 Java record 可省略或 null；仅 Agent 使用 Memory                                                                                            |
| Agent `message`                             | 同 Chat 的输入约束                                       | 当前同名字段；仍需确认字符计数                                                                                                                  |
| Agent `conversationId` / `executionId`      | 服务端返回非空 ID                                        | 当前已有；executionId 用于执行关联，不能用作调用授权                                                                                            |
| Agent `toolCallCount`                       | 非负整数                                                 | 当前已有；大于零只证明存在 Tool 调用，不能证明所有数字有依据                                                                                    |
| Agent `content`                             | 非空、不可信文本                                         | 当前已有；无结构化证据字段，未来证据展示需独立设计                                                                                              |
| HTTP Error `requestId` / `code` / `message` | 请求关联 ID、稳定枚举、安全文案                          | 当前 `{timestamp,status,code,message,path}`；已有 `INVALID_REQUEST`、`AI_SERVICE_ERROR`、`AGENT_TIMEOUT`、`AGENT_TOOL_LIMIT` 等，但无 requestId |

对应 `.schema.json` 声明每个字段及额外字段拒绝规则。JSON 与 SSE fixtures 全为自创问题、普通知识与 `synthetic-*` 标识，不含真实统计。采用 JSON Schema draft-07，使用现有 ESLint 开发依赖的 Ajv 校验：`pnpm test:contracts`。这是一条本地样例检查入口；后续后端须复制同一 fixtures 并以 Java 测试确认才算双仓库契约就绪。

## 聊天流式响应

`POST /api/v1/chat` 和 `POST /api/v1/conversations/{id}/turns` 接收原来的 JSON 请求。客户端发送 `Accept: text/event-stream, application/json`，并根据响应 Content-Type 选择 SSE 或 JSON。旧服务返回 JSON 时同一请求可直接读取。

| SSE 事件 | JSON payload | 语义 |
| --- | --- | --- |
| `delta` | `{"text":"…"}` | 临时回答片段，按到达顺序追加 |
| `done` | 聊天响应或完整站主轮次 | 最终文本、依据及请求 ID。站主轮次已保存，重试可返回原轮次 |
| `error` | `{status,requestId,code,message}` | 流开启后发生的错误，浏览器按状态映射安全提示 |

首个 SSE 注释用于刷新响应头。鉴权和请求校验失败在流开启前返回 HTTP JSON 错误。请求 ID 可从 `X-Request-Id` 读取，站主重放轮次以 `done` 中的原始请求 ID 为准。需要先验证引用或数值的回答可直接发送 `done`。一次流以 `done` 或 `error` 结束。连接中断、失败或取消时，浏览器丢弃临时文本。浏览器在 60 秒内等候完整响应，站主手动重试复用轮次 ID。SSE 暂无断点续传或自动重发。

## 身份与上线条件

conversationId 仅定位 Memory。当前进程内有界 Memory 不提供持久存储、身份隔离、并发会话序列化或删除 API 的生产承诺。正式接入需把 conversationId 绑定认证主体；禁止通过任意 ID 读取其他用户上下文。

后续上线门槛：双方确认对称 Java/TS DTO、字符计数和 fixtures；真实供应商 SSE 的 terminal/cancel 验证；服务端认证及 conversation ownership；HTTPS 同源反向代理或受限 CORS；后端数据读取权限与隐私审计；超时、限流、错误关联、访问日志脱敏；生产环境端到端验证。Classic 本地开发问答继续使用 `/api/chat`。版本化私有入口提供 Chat 和训练统计。
