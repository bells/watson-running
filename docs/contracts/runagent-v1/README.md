# RunAgent v1 契约

生产助手使用版本化 Chat、训练统计、站主会话和复盘接口。启用公开访问后，访客省略 `Authorization`，站主发送服务端颁发的 Bearer 令牌。目录中的 JSON Schema 和合成 fixtures 验证客户端契约。Agent 草案仍保留供独立开发参考。

## 运行建议与依据

`POST /api/v1/chat` 接收可选的 `context`，`POST /api/v1/training/stats` 接收可选的 `adviceContext`。城市和当地计划开跑时间提供天气查询上下文，训练查询还可提供目标。服务端在可用时返回 `evidence.knowledge` 和 `evidence.weather`。训练统计可另外返回纯文本 `advice`。

聊天多日预报在 `evidence.weather.dailyForecasts` 返回 1 至 2 个按当地日期升序排列的日预报。每项带 `date`，可选最低温、最高温、最高降水概率和最大风速。只有日期表示该日暂无预报。小时预报和旧记录省略该数组。单轮与整段分享均使用已保存的书籍来源和天气依据，跳过未请求的部分。复制回答只复制正文。

复盘 POST 按活动 ID 生成报告。可选 `adviceContext` 可附上当次请求的天气，响应中顶层 `weather` 只用于当前浏览器展示。报告里的 `knowledge` 可随同已保存的报告由 GET 返回。

## 聊天历史

访客可在 `POST /api/v1/chat` 的 JSON 中附上 `history`。数组按时间升序交替存放 `{"role":"user","content":"…"}` 和 `{"role":"assistant","content":"…"}`，最多四对，每条最多 750 UTF-8 字节。后端校验完整配对、角色及字节长度。

以下接口要求站主 Bearer 令牌，响应带 `Cache-Control: no-store`。会话 ID 和客户端轮次 ID 使用小写 UUID。旧版 `POST /api/v1/chat` 不带历史的请求继续可用。

| 接口                                    | 响应或请求                                                                                                                 |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/conversations`             | 按最近活动返回 `[{id,title,updatedAt}]`，时间为 Unix 毫秒                                                                  |
| `GET /api/v1/conversations/{id}`        | 返回按时间排列的 `[{id,question,answer,askedAt?,requestId?,evidence?}]`                                                                        |
| `POST /api/v1/conversations/{id}/turns` | 请求 `{clientTurnId,create,message,askedAt?,context?}`，返回已保存轮次。首轮用 `create:true`，后续用 `false`。重试复用 `clientTurnId` 并保留原请求 ID |
| `DELETE /api/v1/conversations/{id}`     | 返回 `204`。后续读取或续聊返回 `404`                                                                                       |

`askedAt` 为首次发送时的 Unix 毫秒整数（1 至 253402300799999），只用于展示。站主轮次在普通响应、SSE `done` 和历史详情中返回首次保存的值，幂等重放不覆盖。旧轮次缺失时省略。发布时先升级 RunAgent，再发布前端。

## 训练统计

`POST /api/v1/training/stats` 接收 `training-request.schema.json` 中的两种请求。响应符合 `training-response.schema.json`，带 `requestId` 和 `Cache-Control: no-store`。

- `SUMMARY` 接收 ISO 起止日期。包含首尾，最多 366 天。空区间返回零跑次、零距离、零时长与空配速。配速是总移动秒数除以总公里数后四舍五入。
- `PERSONAL_BEST` 接收 `FIVE_K`、`TEN_K`、`HALF_MARATHON` 或 `MARATHON`。结果是整场活动的估算值，`approximate` 为 `true`。找不到符合条件的活动时 `result` 为 `null`。
- `dataThrough` 表示快照中最近活动日期。兼容的旧数据或空快照可能返回 `null`。
- 无效输入返回 `400 INVALID_REQUEST`，无效令牌返回 `401 UNAUTHORIZED`，快照或 MCP 数据不可用返回 `503 TRAINING_DATA_UNAVAILABLE`。服务端错误消息由客户端映射为固定提示。

## 当前字段与开发接口

| 接口或字段 | 约定 |
| --- | --- |
| v1 Chat `message` | 非空白，最多 4000 Unicode 码点。可附带受限的 `context`，访客可附带 `history` |
| v1 Chat `content` / `evidence?` | 回答文本按不可信 Markdown 渲染，书籍与天气可用结构化依据。赛事来源可作为回答中的安全链接 |
| v1 Chat `requestId` | 新响应使用服务端请求 ID；会话重放返回原回答的请求 ID。旧轮次可缺失 |
| v1 HTTP 错误 | `{requestId,code,message}`。按 HTTP 状态和已知错误码显示安全提示 |
| 开发 `POST /api/chat` / `GET /api/chat/stream` | 本地普通聊天和独立开发流。旧 SSE 使用 `token` 和 `error` |
| 开发 `POST /api/agent` | 现有学习接口使用进程内 Memory；`agent-*.schema.json` 描述保留的 v1 草案 |

`pnpm test:contracts` 使用 Ajv 检查合成 JSON/SSE 样例，字节长度、认证、角色顺序及后端行为另由应用验证。

## 聊天流式响应

`POST /api/v1/chat` 和 `POST /api/v1/conversations/{id}/turns` 接收原来的 JSON 请求。客户端发送 `Accept: text/event-stream, application/json`，并根据响应 Content-Type 选择 SSE 或 JSON。旧服务返回 JSON 时同一请求可直接读取。

| SSE 事件 | JSON payload | 语义 |
| --- | --- | --- |
| `delta` | `{"text":"…"}` | 临时回答片段，按到达顺序追加 |
| `done` | 聊天响应或完整站主轮次 | 最终文本、依据及请求 ID。站主轮次已保存，重试可返回原轮次 |
| `error` | `{status,requestId,code,message}` | 流开启后发生的错误，浏览器按状态映射安全提示 |

首个 SSE 注释用于刷新响应头。鉴权和请求校验失败在流开启前返回 HTTP JSON 错误。请求 ID 可从 `X-Request-Id` 读取，站主重放轮次以 `done` 中的原始请求 ID 为准。需要先验证引用或数值的回答可直接发送 `done`。一次流以 `done` 或 `error` 结束。连接中断、失败或取消时，浏览器丢弃临时文本。浏览器在 60 秒内等候完整响应，站主手动重试复用轮次 ID。SSE 暂无断点续传或自动重发。

## 身份与兼容边界

站主会话先校验 Bearer 令牌。会话 ID 仅定位记录，开发接口的 `conversationId` 仅定位进程内窗口。访客对话历史由浏览器管理，生产访问沿用 HTTPS 同源转发。涉及实时供应商、代理、取消和私有数据时，在授权环境另做端到端检查。

### 排名行与赛报照片

沿用 Markdown 正文，JSON、SSE `done` 和历史接口不新增字段。服务端只为已采信且图注匹配的总榜行追加可选图片。下面是合成示例。

```markdown
2027-01-01 青溪女子半程马拉松成绩（公开报道，完整官方榜单待核实）

**女子半程**

- 总榜第一名：林甲，1:14:23（净成绩） 〔1〕 ![赛报照片·林甲](https://cdn.xkb.com.cn/webpic/W0202701/W020270101/W020270101123456789012.jpg)

来源 〔1〕[www.xkb.com.cn](<https://www.xkb.com.cn/articleDetail/123>)
```

Classic 和 Dashboard 只对上述排名行启用照片。姓名、来源编号、原文和图片地址必须匹配新快网的 HTTPS 规则。浏览器直接向该 CDN 请求照片，采用懒加载和 `no-referrer`。点击照片打开报道原文，缺图或加载失败保留名次和成绩。官方领奖台可展示排名样式。普通 Markdown 图片仍不加载。
