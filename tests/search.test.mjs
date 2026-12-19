import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tsModule } from './ts-loader.mjs';

const { searchFiles } = await import(
  tsModule(new URL('../plugins/search.ts', import.meta.url))
);
const shell = '<title>Watson Running</title><div id="root"></div>';
const run = {
  run_id: 7654321,
  type: 'Run',
  distance: 2500,
  moving_time: '0:12:00',
  start_date_local: '2025-01-02 12:01:02',
  location_country: '深圳:广东',
  name: '<script>private-label</script>',
  summary_polyline: 'private-route',
  average_heartrate: 173,
};

test('search pages publish running aggregates and stable identities, not individual records', () => {
  const files = searchFiles(shell, '/', true, [
    run,
    { ...run, type: 'Ride', distance: 99999 },
    { ...run, run_id: 7654322, start_date_local: '2024-08-11 01:02:03' },
  ]);
  const titles = new Set();
  for (const slug of ['', 'summary', 'journey']) {
    const html = files.get((slug || 'index') + '.html');
    const canonical = 'https://run.watsonzhu.cn/' + slug;
    assert.ok(html.includes(`rel="canonical" href="${canonical}"`));
    assert.ok(html.includes(`property="og:url" content="${canonical}"`));
    assert.ok(files.get('sitemap.xml').includes(`<loc>${canonical}</loc>`));
    assert.ok(files.get('llms.txt').includes(`(${canonical})`));
    const json = JSON.parse(
      html.match(/type="application\/ld\+json">([^<]+)/)[1]
    );
    assert.equal(
      json['@graph'].find((node) => node['@type'] === 'CollectionPage').url,
      canonical
    );
    titles.add(html.match(/<title>([^<]+)/)[1]);
    assert.match(html, /2025-01-02.*2 次跑步记录.*5.0 公里/);
  }
  assert.equal(titles.size, 3);
  assert.match(files.get('summary.html'), /2025<.*2\.5<.*2024<.*2\.5</s);
  assert.match(files.get('journey.html'), /1 个中国省级行政区/);
  assert.match(files.get('activity.html'), /noindex/);
  assert.doesNotMatch(files.get('activity.html'), /canonical|ld\+json|累计/);
  assert.doesNotMatch(
    [...files.values()].join(''),
    /765432|private-|深圳|173|12:01:02|\/activity\//
  );
});

test('dashboard at a subpath advertises only available routes and handles empty data', () => {
  const files = searchFiles(shell, '/watson-running/', false, []);
  assert.equal(files.has('summary.html'), false);
  assert.match(files.get('index.html'), /目前没有公开的跑步记录/);
  assert.match(files.get('index.html'), /href="\/watson-running\/journey"/);
  assert.match(files.get('robots.txt'), /Disallow: \/watson-running\/api\//);
  assert.match(
    files.get('robots.txt'),
    /Sitemap: https:\/\/run.watsonzhu.cn\/watson-running\/sitemap.xml/
  );
  for (const file of ['llms.txt', 'sitemap.xml']) {
    assert.doesNotMatch(files.get(file), /summary|activity|api\/|NaN/);
    assert.match(files.get(file), /watson-running\/journey/);
  }
});

test('assistant guide publishes the same FAQ, examples and source links for both themes', () => {
  for (const [classic, base] of [
    [true, '/'],
    [false, '/watson-running/'],
  ]) {
    const files = searchFiles(shell, base, classic, [run]);
    const canonical =
      'https://run.watsonzhu.cn' + base + 'ai-running-assistant';
    const guide = files.get('ai-running-assistant.html');
    assert.ok(
      files
        .get('index.html')
        .includes('href="' + base + 'ai-running-assistant"')
    );
    assert.match(
      files.get('index.html'),
      /<title>Watson Running .*AI 跑步助手/
    );
    assert.ok(
      files.get('sitemap.xml').includes('<loc>' + canonical + '</loc>')
    );
    assert.ok(files.get('llms.txt').includes('(' + canonical + ')'));
    for (const doc of [guide, files.get('llms.txt')]) {
      for (const term of [
        '训练知识',
        '跑量统计',
        '跑步天气',
        '赛事日历',
        '比赛成绩',
        '复盘',
        'Running MCP Server',
        'github.com/bells/run-agent',
      ]) {
        assert.ok(doc.includes(term), term);
      }
      assert.doesNotMatch(doc, /private-route|7654321|private-label/);
    }
    const graph = JSON.parse(
      guide.match(/type="application\/ld\+json">([^<]+)/)[1]
    );
    const faq = graph['@graph'].find((node) => node['@type'] === 'FAQPage');
    assert.equal(faq.url, canonical);
    assert.equal(faq.mainEntity.length, 3);
    assert.equal(faq.about['@type'], 'WebApplication');
    const body = guide.split('</script>').at(-1);
    for (const item of faq.mainEntity) {
      assert.ok(body.includes(item.name));
      assert.ok(body.includes(item.acceptedAnswer.text));
    }
  }
});
