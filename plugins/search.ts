import {
  assistantGuide,
  assistantExamples,
  assistantFaq,
  assistantProjects,
  reviewInfo,
} from '../src/core/assistantGuide';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';
import {
  publicPages,
  searchMetadata,
  siteOrigin,
} from '../src/core/searchPages';
import {
  activityPeriod,
  groupActivityPeriods,
  summarizeActivities,
} from '../src/core/activitySummary';
import { formatDistanceMeters } from '../src/core/activityDisplay';
import { runningJourney } from '../src/core/runningJourney';
import { readActivityGeography } from '../src/core/activityGeography';

function searchRun(value: unknown) {
  if (
    !value ||
    typeof value !== 'object' ||
    !('type' in value) ||
    value.type !== 'Run'
  )
    return [];
  if (
    !('run_id' in value) ||
    typeof value.run_id !== 'number' ||
    !('distance' in value) ||
    typeof value.distance !== 'number' ||
    !Number.isFinite(value.distance) ||
    value.distance < 0 ||
    !('start_date_local' in value) ||
    typeof value.start_date_local !== 'string' ||
    !activityPeriod(value.start_date_local, 'day')
  )
    throw new Error('Invalid published run for search statistics');
  return [
    {
      type: value.type,
      run_id: value.run_id,
      distance: value.distance,
      start_date_local: value.start_date_local,
      moving_time:
        'moving_time' in value && typeof value.moving_time === 'string'
          ? value.moving_time
          : '',
      location_country:
        'location_country' in value &&
        typeof value.location_country === 'string'
          ? value.location_country
          : null,
      geography:
        'geography' in value
          ? (readActivityGeography(value.geography) ?? undefined)
          : undefined,
    },
  ];
}

function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderHead(pathname: string, base: string, classic: boolean) {
  const { title, meta, canonical, graph } = searchMetadata(
    pathname,
    base,
    classic
  );
  const tags = Object.entries(meta).map(
    ([key, value]) =>
      `<meta data-search ${key.startsWith('og:') ? 'property' : 'name'}="${key}" content="${escape(value)}">`
  );
  if (canonical && graph) {
    tags.push(
      `<link data-search rel="canonical" href="${escape(canonical)}">`,
      `<script data-search type="application/ld+json">${JSON.stringify(graph).replaceAll('<', '\\u003c')}</script>`
    );
  }
  return [`<title>${escape(title)}</title>`, ...tags].join('\n');
}

// Only render aggregate figures. Never interpolate labels, location text or identifiers from individual records.
function runningFacts(activities: readonly unknown[]) {
  const runs = activities.flatMap(searchRun);
  const summary = summarizeActivities(runs);
  const latest = activityPeriod(
    summary.activities[0]?.start_date_local ?? '',
    'day'
  );
  const total = runs.length
    ? `${latest ? '截至 ' + latest + '，' : ''}Watson 公开了 ${runs.length} 次跑步记录，累计跑步 ${formatDistanceMeters(summary.distanceMeters)} 公里。`
    : '目前没有公开的跑步记录。';
  const years = groupActivityPeriods(runs, 'year').map(
    ({ period, summary }) =>
      `<tr><th scope="row">${period}</th><td>${summary.activities.length}</td><td>${formatDistanceMeters(summary.distanceMeters)}</td></tr>`
  );
  const regions = `按公开记录中的平台地点统计，跑步足迹覆盖 ${runningJourney(runs, 'china').rows.length} 个中国省级行政区、${runningJourney(runs, 'world').rows.length} 个国家。途经地区不单独计入。`;
  return { total, regions, years };
}

function guideMarkup(base: string) {
  return `<h2>试试这样问</h2>
    <ul>${assistantExamples.map(({ label, question }) => `<li><strong>${escape(label)}</strong>　${escape(question)}</li>`).join('')}</ul>
    <h2>单次跑步复盘</h2><p>${escape(reviewInfo)} <a href="${escape(base)}">前往跑步记录</a></p>
    <h2>常见问题</h2>
    ${assistantFaq.map(({ question, answer }) => `<h3>${escape(question)}</h3><p>${escape(answer)}</p>`).join('')}
    <h2>项目与数据来源</h2>
    ${assistantProjects.map(({ name, url, description }) => `<p><a href="${url}">${escape(name)}</a> ${escape(description)}</p>`).join('')}`;
}

export function searchFiles(
  template: string,
  base: string,
  classic: boolean,
  activities: readonly unknown[]
) {
  const root = new URL(base, siteOrigin).href;
  const pages = publicPages(classic);
  const { total, regions, years } = runningFacts(activities);
  const links = pages
    .map((page) => `<a href="${escape(base + page.path)}">${page.heading}</a>`)
    .join(' ');
  const files = new Map<string, string>();
  const render = (slug: string, body: string) =>
    template
      .replace('<title>Watson Running</title>', () =>
        renderHead(slug, base, classic)
      )
      .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
  for (const page of pages) {
    const table =
      page.path === 'summary' && years.length
        ? `<table><caption>按活动当地日期统计，仅含跑步</caption><thead><tr><th>年份</th><th>次数</th><th>距离（公里）</th></tr></thead><tbody>${years.join('')}</tbody></table>`
        : '';
    const body = `<main class="running-index">
      <nav aria-label="Watson Running">${links}</nav>
      <h1>${page.heading}</h1>
      <p>${page.description}</p>
      ${page === assistantGuide ? guideMarkup(base) : '<p>' + total + '</p>'}
      ${page.path === 'journey' ? '<p>' + regions + '</p>' : ''}
      ${table}
    </main>`;
    files.set((page.path || 'index') + '.html', render(page.path, body));
  }
  files.set('activity.html', render('activity', ''));
  files.set(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((page) => `  <url><loc>${escape(root + page.path)}</loc></url>`).join('\n')}
</urlset>
`
  );
  files.set(
    'robots.txt',
    `User-agent: *
Allow: ${base}
Disallow: ${base}api/
Disallow: ${base}activity-details/
Disallow: ${base}run-review-evidence/

Sitemap: ${root}sitemap.xml
`
  );
  files.set(
    'llms.txt',
    `# Watson Running

> Watson 的个人跑步日志。以下数字仅汇总已公开的跑步记录，距离单位为公里，按活动当地日期分组。

${total}
${regions}

## 公开页面

${pages.map((page) => `- [${page.heading}](${root + page.path})：${page.description}`).join('\n')}

## AI 跑步助手

${assistantExamples.map(({ label, question }) => `- ${label}示例：${question}`).join('\n')}

${reviewInfo}

${assistantFaq.map(({ answer }) => answer).join('\n\n')}

${assistantProjects.map(({ name, url, description }) => `- [${name}](${url}) ${description}`).join('\n')}

## 数据口径

- 统计随静态站点重新发布而更新，不代表实时训练情况。
- 跑步距离不能单独证明报名、参赛、完赛或官方成绩。
`
  );
  return files;
}

export function searchIndex(classic: boolean): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'watson-search-index',
    apply: 'build',
    enforce: 'post',
    configResolved(resolved) {
      config = resolved;
    },
    generateBundle: {
      order: 'post',
      async handler(_, bundle) {
        const index = bundle['index.html'];
        if (
          index?.type !== 'asset' ||
          typeof index.source !== 'string' ||
          !index.source.includes('<title>Watson Running</title>') ||
          !index.source.includes('<div id="root"></div>')
        ) {
          throw new Error('Missing search template in index.html');
        }
        const data: unknown = JSON.parse(
          await readFile(
            path.join(config.root, 'src/static/activities.json'),
            'utf8'
          )
        );
        if (!Array.isArray(data))
          throw new Error('Expected a published activity list');
        for (const [fileName, source] of searchFiles(
          index.source,
          config.base,
          classic,
          data
        )) {
          if (fileName === 'index.html') index.source = source;
          else this.emitFile({ type: 'asset', fileName, source });
        }
      },
    },
  };
}
