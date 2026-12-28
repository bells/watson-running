# Watson Running

[简体中文](README.md) · [Live site](https://run.watsonzhu.cn/) · [RunAgent](https://github.com/bells/run-agent) · [Running MCP Server](https://github.com/bells/running-mcp-server)

Watson Running is Watson's personal activity site. It turns records from sports platforms and GPX, TCX, and FIT files into browsable maps, running statistics, and activity history. Both themes connect to RunAgent for running Q&A and training statistics. Classic also supports individual run reviews.

## Pages and features

| Entry | What it does |
| --- | --- |
| Home `/` | Filter activities and explore the linked route map and activity list |
| Summary `/summary` | View mileage, trends, personal bests, weekly streaks, and regional statistics |
| Running Journey `/journey` | Explore the Chinese provincial-level regions and countries represented in published runs |
| Activity `/activity/:runId` | View an individual activity and generate or reopen a RunAgent review for eligible runs |
| [AI running assistant guide](https://run.watsonzhu.cn/ai-running-assistant) | Choose a sample question, edit it and send it when ready. Existing drafts are preserved. The guide explains public data, review availability and how to verify sources. |
| AI running assistant | Ask about running knowledge, city weather, training statistics, race calendars, and verified results. Feature access depends on both frontend and backend configuration |
| Local Textual TUI | Browse generated activities and tracks in the terminal. See the [Python guide](run_page/AGENTS.md) |

The site is configured to use Classic. A single-page Dashboard theme is also built in. Both themes share configuration and static activity data. See [config.yml](config.yml) and the [theme guide](docs/theme-system.md) for theme, language, and display settings.

## Architecture and data boundaries

```mermaid
flowchart TB
    sources["Sports platforms / GPX / TCX / FIT"] --> privateData["Python sync · private SQLite and raw tracks outside Git"]
    privateData --> assets["Generation and privacy filtering · published activity JSON and SVG"]
    assets --> browser["React / TypeScript / Vite · Classic and Dashboard"]
    browser -.->|Same-origin v1 requests| agent["Vercel rewrites to RunAgent"]
    agent -->|training statistics| mcp["Running MCP Server"]
```

- **Activity pages** load static assets bundled with the frontend. Source data changes require regeneration and a new build. The original database and tracks live outside the repository under `RUNNING_DATA_DIR`. [Private data and publishing](docs/private-running-data.md)
- **Assistant requests** go to RunAgent through same-origin routes. Visitor statistics use a separate snapshot derived from published activities. The owner token grants access to the private snapshot. Reviews use numeric evidence derived from published activities, and visitor access can follow each publication automatically or use a fixed list of activity IDs. [Integration guide](docs/run-agent-integration.md)
- **Chat and sources** use SSE or JSON on `POST /api/v1/chat`. Ask about historical mileage, weather, running books, or public races. Verified totals, citations, and elite entry lists appear in the completed answer.
- **Conversation history** automatically saves successful guest turns in the current browser's IndexedDB when enabled. Guests can choose a temporary conversation before the first reply. Owner conversations are stored in RunAgent's SQLite and can resume on another device with the owner token. The token stays in page memory. Copy a request ID or share the conversation as Markdown when reporting a problem.
- **Weather city** can be suggested by the same-origin `/api/visitor-city` endpoint using IP geolocation. Visitors can edit it manually or use browser geolocation to refine it. RunAgent receives the city and relevant time parameters when the weather request is submitted.

## Local development

Use Node.js 24 and pnpm 12.6.0 for the frontend, and Python 3.12 or later for data tools. The checked-in display assets are enough to start the frontend.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

Open <http://localhost:5173/>. To try local chat, start RunAgent on `localhost:8080`. Vite proxies the development-only `POST /api/chat` route. Override the target with `RUN_AGENT_PROXY_TARGET` if needed. RunAgent owns model configuration and credentials.

```bash
pnpm run check
pnpm exec tsc --noEmit
pnpm exec eslint src --ext .ts,.tsx
pnpm run build
```

Run `pnpm test:chat`, `pnpm test:training`, and `pnpm test:contracts` for assistant and data contracts. See the [integration guide](docs/run-agent-integration.md) for Chromium regressions covering history and location, and the [contribution guide](CONTRIBUTING.md) for Python setup and checks. `pnpm run lint` and `pnpm run ci` modify files.

## Deployment

- Vercel serves the production site. [vercel.json](vercel.json) maps public routes to static HTML and defines same-origin rewrites for chat, training stats, conversations, and reviews. Public assistant access and history use `VITE_RUN_AGENT_*` build settings and require matching RunAgent settings.
- Static hosting is available through the [GitHub Pages workflow](.github/workflows/gh-pages.yml) or the supplied [Dockerfile](Dockerfile) and [Nginx configuration](nginx.conf). `PATH_PREFIX` controls the project subpath. Use `/` for a custom domain served at its root.
- The [legacy data sync workflow](.github/workflows/run_data_sync.yml) is paused. The public repository publishes reviewed activity JSON and SVG assets. The private data workflow owns original records and platform credentials. Client-side Mapbox tokens should be public and restricted by URL or domain. [Repository operations](docs/repository-independence.md)

## History and license

The project originated from [`yihong0618/running_page`](https://github.com/yihong0618/running_page), was maintained in [`bells/running_page`](https://github.com/bells/running_page), and became independent at [`v3.0-upstream-baseline`](https://github.com/bells/watson-running/tree/v3.0-upstream-baseline). The baseline preserves the original usage guides. [Chinese guide](https://github.com/bells/watson-running/blob/v3.0-upstream-baseline/README-CN.md) · [English guide](https://github.com/bells/watson-running/blob/v3.0-upstream-baseline/README.md)

Thanks to Yi Hong and all contributors. This repository retains the Git history, original copyright notice, and [MIT License](LICENSE).
