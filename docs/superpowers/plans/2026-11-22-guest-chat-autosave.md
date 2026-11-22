# 访客对话默认自动保存 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 访客完整问答自动保存，刷新后始终是新对话，历史仅主动加载。

**Architecture:** 在 useRunAgentChat 的成功响应路径复用 guestConversations.save/append，保持既有事务及历史数据格式。新会话临时模式和自动保存失败状态由 Hook 管理，Classic 只呈现控件及状态。沿用 IndexedDB，不添加依赖或后端接口。

**Tech Stack:** React 19、TypeScript strict、原生 IndexedDB、现有 Node test + Playwright/Vite。

**Spec:** ../specs/2026-11-22-guest-chat-autosave-design.md

## Global Constraints

- 刷新后打开新对话；不得初始化读取最后会话。
- 保持30天、最多30段、站主/访客隔离、token仅在内存、完整轮次落库。
- 不改真实数据、部署、后端、依赖；不提交或推送。
- 在现有工作目录的 codex/guest-chat-autosave 分支执行，便于本地查看改动。

## Review Focus

- 刷新后的首次请求不能带旧对话上下文。
- 新对话、取消和身份切换不能把迟到回答写入错误会话。
- 保存失败不能使成功回答丢失或重发模型请求。
- 跨标签删除/更新冲突不能静默覆盖、复活记录。
- 临时模式不能写入IndexedDB，主动恢复普通历史后恢复正常追加。

### Task 1: 完整自动保存与新对话交互

**Files:**

- Modify: src/core/hooks/useRunAgentChat.ts（成功轮次、临时模式、失败暂停）
- Modify: src/themes/classic/components/ChatAssistant/index.tsx（状态和临时模式控件）
- Modify: tests/run-agent-history.browser.mjs（真实存储、合成网络响应）
- Modify: docs/run-agent-integration.md（新默认行为）

**Interfaces:**

- Consumes: guestConversations.save(turns), append(id, turns, previousTurnId), read/list/remove/clear；已有ChatTurn和ConversationSummary。
- Produces: useRunAgentChat额外提供temporary:boolean和setTemporary(value:boolean):void；保留saveGuest作为失败后的显式重试，不自动选择历史。

- [x] 写回归并运行RED：自动创建/追加、刷新后空会话、手动恢复、临时会话和存储失败；保留站主隔离和阅读测试。
- [x] 在Hook实现最小自动保存，失败暂停且手动重试不发模型请求；更新控件和文档。
- [x] GREEN：pnpm test:chat:history（含桌面/手机）通过，其他Node测试通过。
- [x] 运行check、tsc、非修复型ESLint、Classic/Dashboard构建；检查diff/公开数据资产不变。
- [x] 对照规格进行独立代码审查并修复重要问题，记录结果；保持未提交。

## 执行记录

- 当前工作树在任务开始时干净。采用当前会话直接实施；不改后端与数据，不创建提交。
- 规格将关闭/重开同一页与刷新区别对待：用户明确要求刷新后的新对话；同页关闭/打开保留现有行为，避免误丢草稿。

- 实现细化：Session记录已保存轮次数；append改为原子追加未保存轮次数组，显式重试不会复制整段历史。保存成功前以独立保存状态保留回答；关闭面板不打断完整轮次的本地保存。

- 收尾审查：冲突后的副本动作单独显示“另存为新对话”；新增真实双标签更新和真实IDB事务锁覆盖保存中关闭/重开。取消测试的无界等待按可能卡住CI的影响提升为重要问题，加路由就绪屏障与6秒超时。对应文案回归已先运行RED。
- 边界裁定：不验证线上后端和跨设备同步，它们不在本次本地访客存储范围；代价是本轮浏览器合成验证不证明线上部署或设备行为。

### 已验证结果（2026-11-22）

- RED：旧实现因缺少默认自动保存失败；审查文案修复前，桌面/手机均因缺少“另存为新对话”失败。
- GREEN：`pnpm test:chat:history` 4/4通过（含1280px与390px完整流程、双标签更新冲突、IDB事务锁下关闭/重开、长回答阅读）。保存与取消案例均使用合成响应，控制等待设有6秒上限。
- `node --test tests/*.test.mjs` 55/55通过。初次受沙箱loopback EPERM限制，授权监听回环地址后同一命令通过；不属于产品失败。
- `pnpm test:training:browser` 17/17、`pnpm test:run-review:browser` 6/6通过；原有天气/训练/复盘与站主隔离保持可用。
- 格式、TypeScript通过；全量ESLint为0 errors/33项既有warnings，修改文件定向检查无warning。
- 收尾审查提出的冲突副本文案、双标签/保存中关闭覆盖、取消测试无界等待已完成一轮修复；没有遗留minor。
- 浏览器插件未提供，使用项目现有Playwright Chromium回归。截图位于`/tmp/guest-chat-autosave-1280.png`与`/tmp/guest-chat-autosave-390.png`，无pageerror；未验证物理移动设备或线上后端。

- Classic/Dashboard双主题构建通过（产物分别为`/tmp/guest-chat-autosave-build-classic`与`/tmp/guest-chat-autosave-build-dashboard`）；config.yml逐字节恢复，公开JSON/详情/轨迹/SVG无diff。所有步骤已完成；工作保留在本地分支且未提交、推送或部署。

### 交付授权

2026-11-22，用户明确要求“提交，合并到main，推送”。此授权覆盖前述实现阶段仅保留本地的限制；交付时重跑检查、审查暂存差异，并核对最终origin/main提交。线上部署与真实后端行为仍须另外核实。
