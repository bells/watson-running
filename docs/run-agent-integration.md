# RunAgent integration boundary

## Public experience

Set `VITE_RUN_AGENT_PUBLIC_API=true` after RunAgent enables public access to the existing v1 routes. Visitors can open the assistant from any Classic or Dashboard page, run book or weather examples, and query training statistics for published runs. Classic also offers public run reviews. The owner can enter a token through **站主访问**. The assistant keeps its draft and active conversation during in-app navigation.

For automatic public reviews, deploy the site's `run-review-evidence/index.json` first, then set `RUN_AGENT_PUBLIC_REVIEW_ALL_PUBLISHED=true` on RunAgent and rebuild the frontend with `VITE_RUN_AGENT_PUBLIC_REVIEW_ALL_PUBLISHED=true`. Every build derives the index (for example `{"schemaVersion":1,"runIds":[42,43]}`) from the same eligible runs as the evidence files. Publishing newly synced runs updates the list automatically. Classic features only the two most recent eligible runs and links every eligible record in the table. Generation still requires a click.

RunAgent checks the published IDs for both visitor reads and generation. Successful checks share the index for 15 seconds. A failed refresh returns 503 without granting access from an expired or static list. Both automatic flags default to false. In manual mode, match the comma-separated `VITE_RUN_AGENT_PUBLIC_REVIEW_IDS` to RunAgent's `RUN_AGENT_PUBLIC_REVIEW_IDS` and rebuild when changing the list.

Chat can send an optional city and planned local start time. Training statistics can include a goal, city and planned local start time when the visitor requests supporting evidence. For a saved review, the visitor can request weather separately using the existing review POST path. The interface displays book titles and weather validity returned by RunAgent.

When a visitor opens the public assistant, the same-origin `/api/visitor-city` Vercel function can suggest a city from Vercel's IP geolocation. The response contains only a city name or `null` and is never cached. The city stays editable, and manual entry works with missing geolocation or static hosting. Weather examples use the displayed city when available and otherwise use Shanghai as an explicit example.

The IP suggestion displays a Chinese city name when it matches the project region catalog. Visitors can select **使用设备定位** to correct a suggestion affected by a proxy. If the browser already grants location access, opening the public assistant automatically checks the device location. The browser rounds both coordinates to two decimal places and queries [BigDataCloud](https://www.bigdatacloud.com/geocoding-apis/free-reverse-geocode-to-city-api) directly. The form keeps only the resulting city. RunAgent receives the city through the existing chat or training request when the visitor submits it. Manual edits cancel pending lookups and suppress automatic location checks for the current page. Unavailable device location leaves the existing city editable.

## Private assistant

`VITE_RUN_AGENT_PRIVATE_CHAT=true` enables the assistant for a private Vercel deployment. With the history flag off, general chat sends the current question to same-origin `POST /api/v1/chat` with a bearer token. Vercel forwards the exact route to RunAgent. The token and transcript live in page memory.

The **我的训练** view also requires `VITE_RUN_AGENT_PRIVATE_TRAINING=true` at build time. It reuses the same in-memory token and uses a separate same-origin `POST /api/v1/training/stats` route. **日期汇总** supports the last 7 or 30 calendar days, including today in the browser's timezone, or a custom inclusive range up to 366 days. **个人最佳** queries an estimated whole-activity result for the selected distance. Results show the latest activity date in the snapshot when known. The view clears private results when closed, when returning to chat, or when the token changes. Training queries send only their dates or distance selector. RunAgent computes results from the private MCP data path without a model call.

Both production build flags default to off. Keep the training flag off until the backend route and selected dataset have completed the release smoke test. The existing activity pages continue to load the separately published static snapshot. The development-only chat path remains `POST /api/chat`.

Public and owner v1 chat request SSE through the same-origin POST routes, including saved owner turns. Model text appears as it arrives. Validated book citations, race evidence and running statistics appear in the completed answer. Cancelling discards the draft and keeps the question available to edit. The browser saves only a completed guest answer. Older backends can respond with JSON on the same request. See the [wire contract](contracts/runagent-v1/README.md#聊天流式响应).

The application also implements these unversioned backend APIs for separate use:

| Backend API            | Current source contract                                                                                                                                                                                                                        | Frontend status           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `GET /api/chat/stream` | `message` query parameter (1–4000 characters); UTF-8 SSE `token` data fragments or a safe `error` event; no explicit completion event or event ID                                                                                              | No stream client or entry |
| `POST /api/agent`      | `{ "conversationId"?: string, "message": string }` → `{ "conversationId": string, "executionId": string, "toolCallCount": number, "content": string }`; `conversationId` is at most 100 characters and limited to letters, digits, `_` and `-` | No Agent client or entry  |

`/api/agent` has bounded, process-local conversation Memory and Running Tools for summary, recent runs and personal best. `/api/chat` and `/api/chat/stream` remain stateless across requests, although they can invoke a Running Tool during one request. A `conversationId` is neither authentication nor authorization. See the [backend integration guide](https://github.com/bells/run-agent/blob/main/docs/watson-running-integration.md) for the production contract.

## 助手历史对话

先部署支持历史参数和站主会话接口的 RunAgent，再用 `VITE_RUN_AGENT_CHAT_HISTORY=true` 构建前端。该开关适用于两套主题中已启用的公开或站主问答。站主会话需要在 RunAgent 开启 `RUN_AGENT_CONVERSATIONS_ENABLED=true`，并配置 SQLite 卷和 Caddy 会话路由。

- 访客对话默认自动保存：首轮完整回答成功后写入当前站点的 IndexedDB，后续完整轮次追加，按最近活动保留 30 天、最多 30 个会话。刷新页面后重新打开助手始终是新对话，仅主动从历史中选择才恢复旧问答。同一页关闭后重开仍保留当前内存会话。
- 新会话可在首轮完成前选择 **临时对话（不保存）**，问答仅保留在本页。空会话、草稿、失败与取消的请求不写入历史；共用浏览器的访客能查看已保存记录，也可删除单条或清空本机历史。
- 保存失败不影响查看回答和继续问答，界面明确提示未保存并暂停自动写入；**重试保存**只重试本地存储，不重发模型请求。追加失败后的重试原子追加尚未落库的完整轮次，避免重复记录。发现记录被其他标签删除/更新时不覆盖或自动重建，用户仍可主动点击 **另存为新对话**，明确创建当前问答的独立副本。
- 站主授权后，完整问答自动写入 RunAgent 的 SQLite。换设备后用同一站主令牌访问。退出站主模式会卸下站主对话。令牌仍只保留在页面内存中。
- 续聊最多使用最近四个完整轮次，每条保留最多 750 UTF-8 字节。页面可回看完整消息。访客由浏览器提交近期文本，站主由 RunAgent 读取历史，对话上下文中用占位文字代替私有统计答复。
- 用 `pnpm test:chat:history` 运行本地 Chromium 回归。测试使用合成响应。

## 会话分享与请求排查

打开 **AI 跑步助手 → 分享会话 → 复制会话**，可以把当前会话的问答、已保存的会话 ID、每轮的 `requestId` 和当前显示的失败信息一并粘贴到 Codex。可以先在文本框里查看内容。定位单轮请求时，在回答下方选择 **更多 → 复制请求 ID**。失败提示旁仍可点击 **复制 ID**。

提问气泡下按北京时间显示首次发送时间，桌面悬停或键盘聚焦可见，触屏常驻。旧轮次没有时间时省略。回答下方的 **复制回答** 仅复制正文，**分享本轮** 仅预览并复制该轮问答及其请求 ID。分享文本保留角色及完整日期。

新完成的访客和站主问答会随历史保留后端返回的 ID。较早的记录和开发版 `/api/chat` 可能没有 ID。浏览器未收到 RunAgent 响应时，也可能只显示本地错误。分享内容由浏览器生成，仅在点击复制时写入剪贴板。可直接选中文字手动复制。

在香港优先到 RunAgent 宿主机持久日志用分享的 ID 搜索 `requestId=<ID>`，即可查看对应问答请求的路由、状态和耗时。站主续聊发生幂等重试时，会话保留生成原回答的 ID。

## Classic post-run review

`VITE_RUN_AGENT_RUN_REVIEW=true` enables the private review entry on Classic. Use the activity detail page to query a saved report with `GET /api/v1/runs/{runId}/review` or explicitly start one with `POST` on the same path. Both calls use the existing in-memory Bearer token. The browser submits the activity ID in the path and an empty body.

Vite publishes the corresponding numeric evidence at `run-review-evidence/{runId}.json` from the same existing activity snapshot. The projection contains distance, moving duration and eligible split numbers. RunAgent verifies the projection, computes the comparison and stores the private report. The UI uses the backend state to show available, generating, already saved, or failed.

JoyRun may insert a half-marathon or marathon timing point inside a kilometre. The site joins the two parts for display and evidence only after checking the marker and cumulative totals. The stored activity stays unchanged.

A v1 report may include `pacing` with `sections`, `reanalyzed`, and optional `suspectKm` and `caution`. Section numbers (`fromKm`, `toKm`) are inclusive and start at 1. The moving-time interval is `[startSecond, endSecond)`. The three pace fields (`paceSecondsPerKm`, `fastest`, `slowest`) are seconds per kilometre. A suspected distance jump suppresses half-run totals. In this case the device totals use SUMMARY and the sections skip the suspect kilometre. Reanalysis keeps the original generation time and does not replace the stored report.

The browser matches the section boundaries to the existing activity detail before comparing heart rate, cadence or estimated stride. Each metric needs at least three distinct time slots and 75% coverage. A missing value is omitted or shown as a dash. Samples, sensor metrics and routes stay out of the model request. The anomaly label is an estimate and does not correct the official race result.

Run `pnpm test:run-review:evidence`, `pnpm test:run-review:ui` and `pnpm test:run-review:browser` for the local fixture suite. Enable the production feature only after confirming the exact proxy routes and approved model inputs.

## Local development chat

1. Keep RunAgent running at `http://localhost:8080` with its existing server-side model configuration. No model credentials belong in this frontend.
2. Use Node 24 and the repository's pnpm 12.6.0, then run `pnpm install --frozen-lockfile` and `pnpm dev`.
3. Open the Vite URL and click **AI 跑步助手**. Type a question or select an example, then send. Enter sends; Shift+Enter inserts a newline; IME confirmation does not send.
4. To use another backend address, copy `.env.development.example` to the gitignored `.env`, set `RUN_AGENT_PROXY_TARGET`, and restart Vite. A shell variable with the same name also works. This is a Vite-server variable, not a `VITE_*` client variable.

For regular local development the browser sends same-origin `POST /api/chat`. The Vite development server proxies `/api` to RunAgent. Existing `PATH_PREFIX` / `BASE_URL` behavior is preserved. The development proxy is available in Vite dev mode. Vercel functions stream chat and saved conversation turns to RunAgent. They forward the optional two-letter `X-Vercel-IP-Country` hint for questions about domestic races. The hint describes the network exit and has no role in authorization. The functions omit city, coordinates, cookies and client IP headers. Vercel rewrites the training, conversation management and review routes. See the [rewrite configuration](../vercel.json).

Requests time out after 60 seconds, including response-body reading. Empty input and duplicate sends are prevented. Failure retains the editable question; retry requires an explicit user action. Clear removes draft/transcript/errors and cancels the browser wait. Close/Escape cancels the wait while retaining the question and transcript, then restores entry focus. Cancellation does **not** guarantee that backend/provider work or billing stops.

Markdown uses `react-markdown` with `remark-gfm` for tables, skips raw HTML, keeps safe link handling and suppresses images. Guest history uses IndexedDB when enabled. Retry and cancellation are explicit user actions. The browser renders the backend's text and returned evidence. RunAgent owns model selection, retrieval, and tool calls.

### Verification

- `pnpm test:chat`: isolated Node 24 HTTP-boundary tests for request shape, failures, timeouts, SSE terminal events, JSON compatibility, and cancellation. The suite uses synthetic responses.
- Frontend gates: `pnpm run check`, `pnpm exec tsc --noEmit`, `pnpm exec eslint src --ext .ts,.tsx`, `pnpm run build`; build both Classic and Dashboard after shared-layer changes, restoring config afterwards.
- Training contracts: `pnpm test:training` covers payload minimization, authentication, dates, error mapping, freshness, and cancellation. `pnpm test:contracts` also validates the synthetic JSON fixtures.
- Assistant browser regression: install Chromium with `pnpm exec playwright install chromium`, then run `pnpm test:training:browser`. The suite starts a loopback Vite server, exercises private training and general chat on desktop and mobile, and covers public city suggestion and manual entry with synthetic API responses.
- Development chat browser regression: with a Classic dev page open in a Playwright CLI session, run `playwright-cli -s=runagent run-code --filename tests/run-agent-chat.browser.js`. Every chat request in this script is intercepted; it never calls RunAgent. Screenshots go to `/tmp/runagent-*.png`.
- Browser smoke: open, submit “一周大概跑几次比较合适”, check same-origin request and real answer. Separately simulate failure/slow responses for retries, duplicate sends and clear/close races. Check desktop/narrow layouts, light/dark, focus, composition and scroll preservation. Synthetic composition does not replace physical IME/device checks.
- Run evidence and any remaining limitations are recorded in `openspec/changes/add-runagent-chat-ui/verification.md`.

## Repository responsibilities and transport

| Repository | Responsibility |
| --- | --- |
| [Watson Running](https://github.com/bells/watson-running) | React/TypeScript UI, static activity generation, same-origin requests, stream rendering, and guest history |
| [RunAgent](https://github.com/bells/run-agent) | Versioned API, authorization, intent routing, source verification, model execution, and owner history |
| [Running MCP Server](https://github.com/bells/running-mcp-server) | Read-only statistics over isolated public and private snapshots, consumed by RunAgent over loopback |

Production routes go from the browser through Vercel's same-origin rewrites to RunAgent. JSON handles training, review, and conversation reads. The two v1 chat POST routes support JSON or UTF-8 SSE. The unversioned developer chat remains a separate entry point.

Keep Java records and TypeScript types aligned, preserve request IDs and terminal events, and use safe structured error codes. Check both compatibility responses and failure or cancellation before changing a shared payload. Synthetic contract fixtures are documented separately. [v1 wire contract](contracts/runagent-v1/README.md)

## Data and privacy

- The activity pages read static published assets. Chat sends the question, optional city and planned time, and bounded guest history where enabled.
- Training sends dates or a distance selector. Review starts from a published activity ID. Backend evidence uses published numeric projections or read-only snapshots with the appropriate scope.
- Keep model credentials, private SQLite, raw GPS and platform credentials server-side. Browser storage can contain user-entered text, so temporary chat is available for shared browsers.
- Profile and race answers render server-verified totals, sources, and qualifiers. A late roster change or result requires updated evidence from the backend.

## Production verification

After backend deployment, use a known historical year and a matching relative-year question to check the same date range. Query an elite field and confirm the event edition, group labels, and linked source. Test a same-origin SSE request that reaches `done`, plus a JSON request. Check actual browser rendering, cancellation, and owner history separately when those paths change.

The 2026-12-06 Hong Kong release verified public historical-year and Shanghai elite-field answers over the same-origin API, including SSE completion. That check exercised the public endpoint. Browser UI, provider cancellation, and authorized owner history require separate acceptance. [Backend release evidence](https://github.com/bells/run-agent/blob/main/deploy/README.md#生产探测)
