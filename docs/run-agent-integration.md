# RunAgent integration boundary

## Public experience

Set `VITE_RUN_AGENT_PUBLIC_API=true` after RunAgent enables public access to the existing v1 routes. Visitors can open the assistant from any Classic or Dashboard page, run book or weather examples, and query training statistics for published runs. Classic also offers curated public run reviews. The owner can enter a token through **站主访问**. The assistant keeps its draft and active conversation during in-app navigation.

Set `VITE_RUN_AGENT_PUBLIC_REVIEW_IDS` to the comma-separated activity IDs configured in RunAgent's public review allowlist. Classic links only to matching eligible activities from the site's published snapshot. If those IDs or the published snapshot change, rebuild the frontend after coordinating the backend allowlist.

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

`/api/agent` has bounded, process-local conversation Memory and Running Tools for summary, recent runs and personal best. `/api/chat` and `/api/chat/stream` remain stateless across requests, although they can invoke a Running Tool during one request. A `conversationId` is neither authentication nor authorization. The backend's `docs/watson-running-integration.md` still uses a v0.2 status table; the current controller, model and Memory sources are the status authority until that document is updated in its own repository.

## Classic 历史对话

先部署支持历史参数和站主会话接口的 RunAgent，再用 `VITE_RUN_AGENT_CHAT_HISTORY=true` 构建前端。该开关适用于已启用的 Classic 公开或站主问答。新部署需在 RunAgent 上启用 `RUN_AGENT_CONVERSATIONS_ENABLED=true`，并配置 SQLite 持久卷和 Caddy 会话路由。

- 访客对话默认自动保存：首轮完整回答成功后写入当前站点的 IndexedDB，后续完整轮次追加，按最近活动保留 30 天、最多 30 个会话。刷新页面后重新打开助手始终是新对话，仅主动从历史中选择才恢复旧问答。同一页关闭后重开仍保留当前内存会话。
- 新会话可在首轮完成前选择 **临时对话（不保存）**，问答仅保留在本页。空会话、草稿、失败与取消的请求不写入历史；共用浏览器的访客能查看已保存记录，也可删除单条或清空本机历史。
- 保存失败不影响查看回答和继续问答，界面明确提示未保存并暂停自动写入；**重试保存**只重试本地存储，不重发模型请求。追加失败后的重试原子追加尚未落库的完整轮次，避免重复记录。发现记录被其他标签删除/更新时不覆盖或自动重建，用户仍可主动点击 **另存为新对话**，明确创建当前问答的独立副本。
- 站主授权后，完整问答自动写入 RunAgent 的 SQLite。换设备后用同一站主令牌访问。退出站主模式会卸下站主对话。令牌仍只保留在页面内存中。
- 续聊的模型上下文包括最近最多四个完整轮次，每条保留最多 750 UTF-8 字节。页面可回看完整消息。访客由浏览器提交近期文本，站主由 RunAgent 读取该会话记录。
- 用 `pnpm test:chat:history` 运行本地 Chromium 回归。测试使用合成响应。

## 会话分享与请求排查

打开 **AI 跑步助手 → 分享会话 → 复制会话**，可以把当前会话的问答、已保存的会话 ID、每轮的 `requestId` 和当前显示的失败信息一并粘贴到 Codex。可以先在文本框里查看内容。只需定位一轮时，可在回答下方或失败提示旁点击 **复制 ID**。

新完成的访客和站主问答会随历史保留后端返回的 ID。较早的记录和开发版 `/api/chat` 可能没有 ID。浏览器未收到 RunAgent 响应时，也可能只显示本地错误。分享内容由浏览器生成，仅在点击复制时写入剪贴板。可直接选中文字手动复制。

在 RunAgent 容器日志里用分享的 ID 搜索 `requestId=<ID>`，即可查看对应问答请求的路由、状态和耗时。站主续聊发生幂等重试时，会话保留生成原回答的 ID。

## Classic post-run review

`VITE_RUN_AGENT_RUN_REVIEW=true` enables the private review entry on Classic. Use the activity detail page to query a saved report with `GET /api/v1/runs/{runId}/review` or explicitly start one with `POST` on the same path. Both calls use the existing in-memory Bearer token. The browser submits the activity ID in the path and an empty body.

Vite publishes the corresponding numeric evidence at `run-review-evidence/{runId}.json` from the same existing activity snapshot. The projection contains distance, moving duration and eligible split numbers. RunAgent verifies the projection, computes the comparison and stores the private report. The UI uses the backend state to show available, generating, already saved, or failed.

Run `pnpm test:run-review:evidence`, `pnpm test:run-review:ui` and `pnpm test:run-review:browser` for the local fixture suite. Enable the production feature only after confirming the exact proxy routes and approved model inputs.

## Local development chat

1. Keep RunAgent running at `http://localhost:8080` with its existing server-side model configuration. No model credentials belong in this frontend.
2. Use Node 24 and the repository's pnpm 12.6.0, then run `pnpm install --frozen-lockfile` and `pnpm dev`.
3. Open the Vite URL and click **AI 跑步助手**. Type a question or select an example, then send. Enter sends; Shift+Enter inserts a newline; IME confirmation does not send.
4. To use another backend address, copy `.env.development.example` to the gitignored `.env`, set `RUN_AGENT_PROXY_TARGET`, and restart Vite. A shell variable with the same name also works. This is a Vite-server variable, not a `VITE_*` client variable.

For regular local development the browser sends same-origin `POST /api/chat`. The Vite development server proxies `/api` to RunAgent. Existing `PATH_PREFIX` / `BASE_URL` behavior is preserved. The development proxy is available in Vite dev mode. Vercel uses its own rewrite for the authenticated `/api/v1/chat` endpoint.

Requests time out after 60 seconds, including response-body reading. Empty input and duplicate sends are prevented. Failure retains the editable question; retry requires an explicit user action. Clear removes draft/transcript/errors and cancels the browser wait. Close/Escape cancels the wait while retaining the question and transcript, then restores entry focus. Cancellation does **not** guarantee that backend/provider work or billing stops.

Markdown uses `react-markdown` with `remark-gfm` for tables, skips raw HTML, keeps safe link handling and suppresses images. There is no localStorage/sessionStorage transcript, automatic retry, Agent client, RAG, model configuration or browser-sent activity context in this frontend milestone. Backend Tool use is decided by RunAgent; the current UI does not attest that any particular answer used a Running Tool.

### Verification

- `pnpm test:chat`: isolated Node 24 HTTP-boundary tests (no model requests), covering payload/privacy, input, HTTP/network failures, invalid JSON/content, timeout and cancellation.
- Frontend gates: `pnpm run check`, `pnpm exec tsc --noEmit`, `pnpm exec eslint src --ext .ts,.tsx`, `pnpm run build`; build both Classic and Dashboard after shared-layer changes, restoring config afterwards.
- Training contracts: `pnpm test:training` covers payload minimization, authentication, dates, error mapping, freshness, and cancellation. `pnpm test:contracts` also validates the synthetic JSON fixtures.
- Assistant browser regression: install Chromium with `pnpm exec playwright install chromium`, then run `pnpm test:training:browser`. The suite starts a loopback Vite server, exercises private training and general chat on desktop and mobile, and covers public city suggestion and manual entry with synthetic API responses.
- Development chat browser regression: with a Classic dev page open in a Playwright CLI session, run `playwright-cli -s=runagent run-code --filename tests/run-agent-chat.browser.js`. Every chat request in this script is intercepted; it never calls RunAgent. Screenshots go to `/tmp/runagent-*.png`.
- Browser smoke: open, submit “一周大概跑几次比较合适”, check same-origin request and real answer. Separately simulate failure/slow responses for retries, duplicate sends and clear/close races. Check desktop/narrow layouts, light/dark, focus, composition and scroll preservation. Synthetic composition does not replace physical IME/device checks.
- Run evidence and any remaining limitations are recorded in `openspec/changes/add-runagent-chat-ui/verification.md`.

## Repository responsibilities

### watson-running

Repository: <https://github.com/bells/watson-running>

- React and TypeScript user experience
- Running dashboard, maps, charts, statistics, and history
- RunAgent conversation and insight presentation
- Browser-side request lifecycle, reconnect state, cancellation, and error feedback
- Typed client contracts for REST responses and SSE events

### run-agent

Repository: <https://github.com/bells/run-agent>

- Java 21 and Spring Boot runtime
- Spring AI model integration
- Tool calling and agent orchestration
- Bounded process-local conversation Memory for `/api/agent`; durable memory and runner-profile persistence are future work
- v0.5 local Knowledge QA RAG through separate `/api/knowledge/ask` and local-profile `/api/knowledge/search`; not integrated in Watson Running
- MCP integration (future)
- Evaluation, tracing, safety controls, and service-side authorization

The Java service remains a separate repository and deployment unit. Do not copy its runtime, model credentials, memory store, or business logic into Watson Running.

## Planned transport

```text
watson-running
        |
        | HTTPS REST
        | - commands and bounded queries
        | - conversation/session lifecycle
        |
        | SSE
        | - streamed model output
        | - tool progress
        | - completion and error events
        v
run-agent
```

REST is intended for request/response operations and resource lifecycle. SSE is intended for one-way streamed results. The first integration should not add WebSocket infrastructure unless a verified bidirectional requirement appears.

## Future production contract rules

- Define every cross-repository payload explicitly in Java and TypeScript.
- Version externally visible endpoints, starting with `/api/v1`.
- Give every SSE event a stable event name and typed data payload.
- Include request or conversation identifiers so reconnects and duplicate events can be handled deterministically.
- Treat model output and tool output as untrusted data.
- Keep provider keys and service credentials exclusively in RunAgent.
- Return structured error codes; do not make the UI parse exception messages.
- Add timeouts, cancellation, retry limits, and an observable terminal state.

## Data and privacy

Running tracks contain precise locations. The first RunAgent integration must define the minimum data sent to the service and reuse Watson Running's existing privacy filtering. Raw GPX, exact start/end points, platform credentials, and repository Secrets must not be exposed to the browser or model by default.

## Deferred frontend data-aware integration scope

Deferred; not part of the ordinary-chat milestone:

1. A reviewed, versioned contract for the backend's existing read-only Running Tools; no new browser access to raw activity files.
2. A typed question request with a bounded activity-data context.
3. Versioned answer streaming uses explicit `done` and `error` events.
4. Explicit empty, loading, reconnecting, cancelled, failed, and complete UI states.
5. Contract tests shared as fixtures between the two repositories.
6. Evaluation cases for numerical correctness, privacy, and unsupported questions.

Not in v0.1:

- Writing or deleting activities
- Editing the SQLite database from RunAgent
- Moving the Python synchronization pipeline into Java
- Sending platform credentials to the browser or LLM
- Combining both repositories into a monorepo

## 2026-10-07 source review and proposed v1 fixtures

See [v1 contract](contracts/runagent-v1/README.md) for field-by-field differences, draft-07 schemas, synthetic JSON/SSE fixtures, terminal events, safe errors, timeout/cancellation, manual retry and reconnect limits. Run `pnpm test:contracts` to validate these local examples. The production assistant uses versioned Chat, training and review contracts.

v0.5 RAG is kept in separate Knowledge controllers/services. `QuestionAnswerAdvisor` is used by `KnowledgeQaService`, not globally by `RunAgentService`. RAG does not embed `activities.json` or conversation Memory. This source review confirms the separation of call paths; it does not claim a full v0.5 runtime regression or Knowledge API verification.

### Running Tool read-only data contract

| Boundary       | Current source behavior                                                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input          | Explicit server-side `RUNNING_DATA_PATH` to generated `activities.json`, reread per query; no browser upload                                        |
| Minimal fields | `run_id`, `type`, `distance` (metres), `moving_time` (H:MM:SS or N days, H:MM:SS), `start_date_local` (local calendar date); unknown fields ignored |
| Sports/range   | Only `type=Run`; summary/recent use inclusive date ranges capped at 366 days, recent limit 1–20                                                     |
| Summary        | Count, kilometres and seconds; deterministic server calculation                                                                                     |
| Recent         | ID, date, kilometres, seconds and average pace seconds/km; newest first                                                                             |
| PB             | Whole activities within ±5% of the target distance; fastest average pace, explicitly approximate; no exact split/race PB claim                      |
| Read-only      | No SQLite/GPX/TCX/FIT/SVG writes or sync; missing/invalid data must produce an unavailable result, never invented personal history                  |
| Memory         | Only `/api/agent`, bounded process-local messages; conversationId is not authentication or authorization                                            |

The browser currently sends only `{message}`. Minimum Tool fields are a server read contract, not permission to include activity arrays in chat requests. The current backend response does not provide structured citations or prove which Tool supplied each assertion; the UI therefore does not label ordinary answers as verified personal analysis.

### Privacy and deployment review

- [x] Example messages, IDs and answer content are synthetic; no real run statistics, routes, endpoints, credentials or private notes in fixtures.
- [x] No automatic browser activity context, raw routes or extra source fields in the request schemas.
- [x] No model keys, RAG text/chunks, vector index or local configuration copied into frontend assets.
- [x] Existing development-only entry and same-origin Vite proxy retained; frontend production builds have no ChatAssistant chunk.
- [ ] Backend agrees to v1 DTOs, fixtures and terminal/reconnect rules; frontend checks alone do not satisfy this.
- [ ] Production authentication, conversation ownership, same-origin HTTPS proxy/restricted CORS, rate limits, data permissions and end-to-end deployment acceptance.
