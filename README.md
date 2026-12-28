# Watson Running

[English](README-EN.md) · [线上站点](https://run.watsonzhu.cn/) · [RunAgent](https://github.com/bells/run-agent) · [Running MCP Server](https://github.com/bells/running-mcp-server)

Watson Running 是 Watson 的个人运动主页。它把运动平台或 GPX、TCX、FIT 文件中的记录整理成可浏览的地图、跑步统计和活动历史。两套主题均可通过独立的 RunAgent 使用跑步问答和训练查询，Classic 还支持单次跑步复盘。

## 页面与功能

| 入口 | 功能 |
| --- | --- |
| 首页 `/` | 筛选活动，在轨迹地图和活动列表之间联动 |
| 汇总 `/summary` | 查看跑量、趋势、个人最佳、连续运动周数及地区分布 |
| 跑步之旅 `/journey` | 按历年公开记录的平台地点，查看跑过的中国省级行政区和世界各国 |
| 活动详情 `/activity/:runId` | 查看单次活动。符合条件的跑步可通过 RunAgent 生成或回看复盘 |
| [AI 跑步助手指南](https://run.watsonzhu.cn/ai-running-assistant) | 选择示例在助手里编辑，手动发送。已有草稿会保留。页面还说明公开训练数据范围、复盘条件和来源核对方式 |
| AI 跑步助手（页面内入口） | 查询跑步知识、城市天气、训练统计、赛事日历和已核验成绩。开放范围由前后端配置确定 |
| 本地 Textual TUI | 用终端浏览已生成的活动数据和轨迹，入口见 [Python 指南](run_page/AGENTS.md) |

当前站点配置使用 Classic。仓库同时内置单页 Dashboard 主题，两套主题共享配置与静态活动数据。主题、语言和展示参数见 [config.yml](config.yml) 和 [主题开发说明](docs/theme-system.md)。

## 架构与数据边界

```mermaid
flowchart TB
    sources["运动平台 / GPX / TCX / FIT"] --> privateData["Python 同步 · 仓库外私有 SQLite 与原始轨迹"]
    privateData --> assets["生成与隐私过滤 · 公开活动 JSON 与 SVG"]
    assets --> browser["React / TypeScript / Vite · Classic 与 Dashboard"]
    browser -.->|同源 v1 请求| agent["Vercel 转发至 RunAgent"]
    agent -->|训练统计| mcp["Running MCP Server"]
```

- **展示数据**随前端构建发布。地图、列表和汇总直接读取静态活动资产。更新源数据后需要重新生成和构建。原始数据库和轨迹放在仓库外的 `RUNNING_DATA_DIR`。[私有数据与发布边界](docs/private-running-data.md)
- **助手请求**通过同源路由发往 RunAgent。访客训练统计使用已发布活动的独立快照，站主令牌可查询私有快照。复盘使用从已发布活动提取的数值证据。访客复盘清单可随网站发布自动更新，也可由站主指定活动 ID。[前后端集成说明](docs/run-agent-integration.md)
- **聊天与证据**使用 `POST /api/v1/chat` 的 SSE 或 JSON 响应。可问站主历史跑量、天气、跑步书籍和公开赛事。经服务器核验的统计、引用或精英名单随最终回答展示。
- **会话历史**启用后，访客的成功问答自动保存在当前浏览器的 IndexedDB，可在首轮选择临时对话。站主会话写入 RunAgent 的 SQLite，可用站主令牌跨设备继续。令牌保留在页面内存。可复制单轮请求 ID 或整段会话 Markdown 供排查。
- **天气城市**可由同源 `/api/visitor-city` 给出 IP 建议，也可手动填写或使用浏览器定位修正。提交天气请求时，RunAgent 收到的是城市和相关时间参数。

## 本地开发

前端使用 Node.js 24 与 pnpm 12.6.0，数据工具使用 Python 3.12 或更高版本。仅运行前端时可直接使用仓库提供的展示资产。

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

打开 <http://localhost:5173/>。要试用本地问答，先在 `localhost:8080` 启动 RunAgent，Vite 会将开发入口 `POST /api/chat` 转发过去。可用 `RUN_AGENT_PROXY_TARGET` 覆盖目标地址。模型配置和密钥由 RunAgent 管理。

```bash
pnpm run check
pnpm exec tsc --noEmit
pnpm exec eslint src --ext .ts,.tsx
pnpm run build
```

助手与数据契约可以用 `pnpm test:chat`、`pnpm test:training` 和 `pnpm test:contracts` 检查。历史与定位的 Chromium 回归入口见 [集成与验证说明](docs/run-agent-integration.md)。Python 环境和验证命令见 [贡献流程](CONTRIBUTING.md)。`pnpm run lint` 和 `pnpm run ci` 会修改文件。

## 搜索与 AI 检索

Vite 构建时从已发布的活动 JSON 生成中文 HTML 摘要、规范网址、社交分享标签和 JSON-LD。首页、跑步之旅和 AI 跑步助手指南覆盖两套主题，历年跑量汇总仅在 Classic 发布。访问页面无需执行 JavaScript 即可读取摘要。筛选参数和片段沿用当前页面的规范网址。

- [站点地图](https://run.watsonzhu.cn/sitemap.xml) 列出可索引页面。[抓取规则](https://run.watsonzhu.cn/robots.txt) 排除 API、活动详情数据和跑步复盘证据。单次运动页面声明 `noindex`。这些指令不能代替身份认证。
- [llms.txt](https://run.watsonzhu.cn/llms.txt) 提供公开跑量、地区统计口径、助手示例和来源链接。它是供检索工具选读的文本，实际收录和引用由搜索服务决定。
- 页面定义在 [searchPages.ts](src/core/searchPages.ts)，构建逻辑在 [search.ts](plugins/search.ts)。执行 `pnpm test:search` 和 `pnpm run build` 后可检查 `dist/`。使用子路径部署时，`robots.txt` 只有放在域名根路径才对该域生效。

## 发布

- 生产站点使用 Vercel。[vercel.json](vercel.json) 配置页面路由及聊天、训练统计、会话与复盘的同源转发。公开助手和历史功能通过 `VITE_RUN_AGENT_*` 构建参数启用，并依赖匹配的 RunAgent 服务端开关。
- GitHub Pages 可通过 [Pages 工作流](.github/workflows/gh-pages.yml) 发布静态站点，Nginx 部署可参考 [Dockerfile](Dockerfile) 和 [nginx.conf](nginx.conf)。项目子路径由 `PATH_PREFIX` 控制，自定义域名根路径使用 `/`。
- [旧数据同步工作流](.github/workflows/run_data_sync.yml) 处于暂停状态。公开仓库发布审核后的活动 JSON 与 SVG，原始数据和平台凭据由私有数据流程管理。客户端 Mapbox token 使用受 URL 或域名限制的公开 token。[仓库与运维说明](docs/repository-independence.md)

## 项目来源与许可

项目最初基于 [`yihong0618/running_page`](https://github.com/yihong0618/running_page)，曾在 [`bells/running_page`](https://github.com/bells/running_page) 维护，从 [`v3.0-upstream-baseline`](https://github.com/bells/watson-running/tree/v3.0-upstream-baseline) 开始独立演进。原始使用指南可在基线查看。[中文指南](https://github.com/bells/watson-running/blob/v3.0-upstream-baseline/README-CN.md) · [英文指南](https://github.com/bells/watson-running/blob/v3.0-upstream-baseline/README.md)

感谢 Yi Hong 与历代贡献者的工作。仓库保留 Git 历史、原始版权声明和 [MIT License](LICENSE)。
