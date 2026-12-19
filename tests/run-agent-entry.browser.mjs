import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const activities = JSON.parse(
  readFileSync(new URL('./fixtures/geography-activities.json', import.meta.url))
);

test('every theme page shares one assistant and keeps its draft during navigation', async (t) => {
  process.env.VITE_RUN_AGENT_PUBLIC_API = 'true';
  const cacheDir = await mkdtemp(join(tmpdir(), 'watson-run-agent-entry-'));
  t.after(() => rm(cacheDir, { recursive: true, force: true }));
  const browser = await chromium.launch();
  t.after(() => browser.close());

  for (const [theme, base, width] of [
    ['classic', '/', 1280],
    ['dashboard', '/watson-running/', 390],
  ]) {
    await t.test(theme, async () => {
      const vite = await createServer({
        base,
        cacheDir: join(cacheDir, theme),
        logLevel: 'error',
        server: { host: '127.0.0.1', port: 0 },
        plugins: [
          {
            name: 'test-theme-preset',
            enforce: 'pre',
            transform(source, id) {
              if (id === resolve('config.yml'))
                return source.replace(
                  /^theme_preset: .*$/m,
                  `theme_preset: ${theme}`
                );
            },
          },
        ],
      });
      await vite.listen();
      const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      try {
        page.setDefaultTimeout(4500);
        let chatRequests = 0;
        await page.route('**/*', (route) => {
          const url = new URL(route.request().url());
          if (url.origin !== origin) return route.abort();
          if (
            url.pathname.endsWith('/src/static/activities.json') &&
            !url.search
          )
            return route.fulfill({ json: activities });
          if (url.pathname === '/api/visitor-city')
            return route.fulfill({ json: { city: null } });
          if (url.pathname === '/api/v1/chat') {
            chatRequests++;
            return route.fulfill({
              json: { content: '合成回答', requestId: 'shared-assistant' },
            });
          }
          if (url.pathname.endsWith('/activity-details/201.json'))
            return route.fulfill({ status: 404 });
          return route.continue();
        });
        const launcher = page.getByRole('button', {
          name: 'AI 跑步助手',
          exact: true,
        });
        const dialog = page.getByRole('dialog', { name: 'AI 跑步助手' });
        const draft = dialog.getByRole('textbox', { name: '你的问题' });
        const close = () =>
          dialog.getByRole('button', { name: '关闭聊天' }).click();
        const assertEntry = async () => {
          await launcher.waitFor();
          assert.equal(await launcher.count(), 1);
          assert.equal(
            await launcher.evaluate(
              (button) => getComputedStyle(button).position
            ),
            'fixed'
          );
        };

        await page.goto(origin + base + (theme === 'classic' ? 'summary' : ''));
        await assertEntry();
        await page.getByRole('link', { name: 'AI 助手', exact: true }).click();
        const guide = page.getByRole('main');
        await guide.getByRole('heading', { name: 'AI 跑步助手' }).waitFor();
        const example = guide.getByRole('button', { name: /训练知识/ });
        await example.click();
        await draft.waitFor();
        assert.match(await draft.inputValue(), /T 配速/);
        assert.equal(chatRequests, 0);
        await draft.fill('换页后继续编辑的问题');
        await close();
        assert.equal(
          await example.evaluate(
            (element) => element === document.activeElement
          ),
          true
        );
        await guide.getByRole('button', { name: /赛事日历/ }).click();
        assert.equal(await draft.inputValue(), '换页后继续编辑的问题');
        assert.equal(chatRequests, 0);
        await close();
        await guide.getByRole('button', { name: '打开助手' }).click();
        await draft.waitFor();
        await close();

        await page
          .getByRole('navigation', { name: 'Watson Running' })
          .getByRole('link', { name: '跑步之旅', exact: true })
          .click();
        await page
          .getByRole('heading', { name: '跑步之旅', exact: true })
          .waitFor();
        await assertEntry();
        assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
        assert.equal(
          await page.locator('link[rel="canonical"]').getAttribute('href'),
          'https://run.watsonzhu.cn' + base + 'journey'
        );
        assert.equal(await page.locator('meta[name="description"]').count(), 1);
        await launcher.click();
        assert.equal(await draft.inputValue(), '换页后继续编辑的问题');
        await dialog.getByRole('button', { name: '发送', exact: true }).click();
        await dialog.getByRole('button', { name: '分享会话' }).click();
        const exportText = await dialog
          .getByRole('textbox', { name: '会话分享内容' })
          .inputValue();
        assert.match(exportText, /requestId: `shared-assistant`/);
        await dialog
          .getByRole('button', { name: '训练统计', exact: true })
          .click();
        const endDate = dialog.getByLabel('结束日期');
        assert.equal(await endDate.inputValue(), '2026-01-01');
        await close();

        if (theme === 'dashboard') {
          await page
            .getByRole('button', { name: '轨迹墙', exact: true })
            .click();
          await page
            .getByRole('heading', { name: '轨迹墙', exact: true })
            .waitFor();
          await assertEntry();
        }

        for (const path of ['', 'journey?scope=world', 'activity/201']) {
          await page.goto(origin + base + path);
          await assertEntry();
          await launcher.click();
          await draft.waitFor();
          await close();
        }
      } finally {
        await page.close();
        await vite.close();
      }
    });
  }
});
