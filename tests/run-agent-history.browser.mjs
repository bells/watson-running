import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createServer } from 'vite';

async function bounded(promise) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error('Timed out waiting for the intercepted guest request')
            ),
          6000
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function assertComposerLayout(dialog) {
  const input = dialog.getByRole('textbox', { name: '你的问题' });
  const send = dialog.getByRole('button', { name: '发送', exact: true });
  const [inputBox, sendBox, panelBox] = await Promise.all([
    input.boundingBox(),
    send.boundingBox(),
    dialog.boundingBox(),
  ]);
  assert.ok(sendBox.x >= inputBox.x + inputBox.width);
  assert.ok(
    Math.abs(sendBox.y + sendBox.height - inputBox.y - inputBox.height) < 2
  );
  assert.ok(sendBox.height >= 44);
  assert.ok(sendBox.x + sendBox.width <= panelBox.x + panelBox.width);
}

async function assertSingleToolRow(dialog) {
  const weather = dialog.getByRole('button', { name: /^天气设置/ });
  const tools = weather.locator('..');
  const row = await tools.boundingBox();
  assert.ok(row.height <= 46, `Composer tools take ${row.height}px`);
  assert.ok(
    await tools.evaluate(
      (element) => element.scrollWidth <= element.clientWidth
    )
  );
  for (const button of await tools.getByRole('button').all()) {
    const box = await button.boundingBox();
    assert.ok(box.height >= 44 && box.width >= 44);
  }
}

test('Classic autosaves guest conversations and opens a fresh conversation after reload', async (t) => {
  process.env.VITE_RUN_AGENT_PUBLIC_API = 'true';
  process.env.VITE_RUN_AGENT_CHAT_HISTORY = 'true';
  const vite = await createServer({
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => vite.close());
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const browser = await chromium.launch();
  t.after(() => browser.close());

  for (const width of [1280, 390]) {
    await t.test(`${width}px`, async () => {
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        hasTouch: width === 390,
        isMobile: width === 390,
        timezoneId: 'America/Los_Angeles',
        colorScheme: width === 390 ? 'light' : 'dark',
        permissions: ['clipboard-read', 'clipboard-write'],
      });
      await context.addInitScript(
        (theme) => localStorage.setItem('theme', theme),
        width === 390 ? 'light' : 'dark'
      );
      const page = await context.newPage();
      try {
        page.setDefaultTimeout(6000);
        const ownerToken = 'a'.repeat(48);
        const ownerHistory = new Map();
        const guestRequests = [];
        const ownerRequests = [];
        let loseOwnerResponse = false;
        let readyGuestReply;
        const guestReplyStarted = new Promise((resolve) => {
          readyGuestReply = resolve;
        });
        let releaseGuestReply;
        const guestReply = new Promise((resolve) => {
          releaseGuestReply = resolve;
        });
        let finishGuestReply;
        const guestReplyFinished = new Promise((resolve) => {
          finishGuestReply = resolve;
        });
        let readyHeldReply;
        const heldReply = new Promise((resolve) => {
          readyHeldReply = resolve;
        });
        const guestSessions = () =>
          page.evaluate(async () => {
            const database = await new Promise((resolve, reject) => {
              const request = indexedDB.open('watson-running-guest-chat', 1);
              request.onupgradeneeded = () =>
                request.result.createObjectStore('conversations', {
                  keyPath: 'id',
                });
              request.onsuccess = () => resolve(request.result);
              request.onerror = () => reject(request.error);
            });
            try {
              return await new Promise((resolve, reject) => {
                const tx = database.transaction('conversations', 'readonly');
                const request = tx.objectStore('conversations').getAll();
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
              });
            } finally {
              database.close();
            }
          });
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.context().route('**/*', async (route) => {
          const url = new URL(route.request().url());
          if (url.origin !== origin) return route.abort();
          if (url.pathname === '/src/static/activities.json' && !url.search)
            return route.fulfill({ json: [] });
          if (url.pathname === '/api/visitor-city')
            return route.fulfill({ json: { city: '深圳' } });
          if (url.pathname === '/api/v1/chat') {
            const body = route.request().postDataJSON();
            guestRequests.push(body);
            if (body.message === '等待中的访客问题') {
              readyGuestReply();
              await guestReply;
              try {
                await route.fulfill({
                  json: { requestId: 'late-guest', content: '迟到的访客回答' },
                });
              } catch {
                // The user already cancelled the browser request.
              } finally {
                finishGuestReply();
              }
              return;
            }
            if (body.message === '失败的访客问题')
              return route.fulfill({
                status: 503,
                json: {
                  requestId: 'guest-failed',
                  message: 'internal details',
                },
              });
            return route.fulfill({
              json: {
                requestId: 'mock-chat',
                content: '合成访客回答',
                evidence:
                  body.message === '保存的半马问题'
                    ? {
                        knowledge: { status: 'NOT_REQUESTED', sources: [] },
                        weather: { status: 'UNAVAILABLE' },
                      }
                    : {
                        knowledge: {
                          status: 'READY',
                          sources: [
                            { title: '合成跑步指南', chapter: '周末训练' },
                          ],
                        },
                        weather: {
                          status: 'READY',
                          city: '深圳',
                          timezone: 'Asia/Shanghai',
                          dailyForecasts: [
                            {
                              date: '2026-12-19',
                              minTemperatureC: 10,
                              maxTemperatureC: 18,
                              maxPrecipitationProbability: 0,
                              maxWindKph: 12,
                            },
                            { date: '2026-12-20' },
                          ],
                        },
                      },
              },
            });
          }
          if (!url.pathname.startsWith('/api/v1/conversations'))
            return route.continue();
          assert.equal(
            route.request().headers().authorization,
            `Bearer ${ownerToken}`
          );
          const [, , , , id] = url.pathname.split('/');
          const method = route.request().method();
          if (!id) {
            return route.fulfill({
              json: [...ownerHistory.entries()].map(([id, turns]) => ({
                id,
                title: turns[0].question,
                updatedAt: 1,
              })),
            });
          }
          if (method === 'DELETE') {
            ownerHistory.delete(id);
            return route.fulfill({ status: 204 });
          }
          if (method === 'GET')
            return route.fulfill({ json: ownerHistory.get(id) });
          const { clientTurnId, askedAt, message, create } = route
            .request()
            .postDataJSON();
          ownerRequests.push({ clientTurnId, askedAt, id, message, create });
          const saved = ownerHistory
            .get(id)
            ?.find((turn) => turn.id === clientTurnId);
          if (saved) return route.fulfill({ json: saved });
          assert.equal(create, !ownerHistory.has(id));
          const turn = {
            id: clientTurnId,
            askedAt,
            question: message,
            answer: '合成站主回答',
            requestId: `owner-${ownerRequests.length}`,
          };
          ownerHistory.set(id, [...(ownerHistory.get(id) ?? []), turn]);
          if (message === '晚到的站主回答') {
            readyHeldReply(() =>
              route.fulfill({ json: { ...turn, answer: '晚到的私有内容' } })
            );
            return;
          }
          if (loseOwnerResponse) {
            loseOwnerResponse = false;
            return route.abort('failed');
          }
          return route.fulfill({ json: turn });
        });

        const open = async () => {
          await page.getByRole('button', { name: 'AI 跑步助手' }).click();
          return page.getByRole('dialog', { name: 'AI 跑步助手' });
        };
        const send = async (dialog, text, answer) => {
          await dialog.getByRole('textbox', { name: '你的问题' }).fill(text);
          await dialog
            .getByRole('button', { name: '发送', exact: true })
            .click();
          await dialog.getByText(answer, { exact: true }).last().waitFor();
          await page.waitForFunction(
            () => document.querySelector('#runagent-question').value === ''
          );
        };

        await page.goto(origin);
        let dialog = await open();
        const saveStatus = dialog.getByText('自动保存在此浏览器', {
          exact: true,
        });
        await saveStatus.waitFor();
        await dialog
          .getByRole('button', { name: '天气设置 · 深圳 · 现在' })
          .waitFor();
        await assertComposerLayout(dialog);
        await assertSingleToolRow(dialog);
        const helpToggle = dialog.getByRole('button', {
          name: '说明',
          exact: true,
        });
        const helpPanel = dialog.locator('#runagent-tool-help');
        const [statusBox, toggleBox] = await Promise.all([
          saveStatus.boundingBox(),
          helpToggle.boundingBox(),
        ]);
        assert.ok(toggleBox.x >= statusBox.x + statusBox.width);
        assert.equal(
          await dialog.getByText('Enter 发送 · Shift+Enter 换行').isVisible(),
          false
        );
        assert.equal(
          await dialog.getByText(/^仅保存在此浏览器/).isVisible(),
          false
        );
        await helpToggle.click();
        assert.deepEqual(
          await helpPanel.getByRole('listitem').allTextContents(),
          [
            '仅保存在此浏览器，共用此浏览器的人也能打开。刷新后从新对话开始。',
            'Enter 发送 · Shift+Enter 换行',
          ]
        );
        await dialog.screenshot({ path: `/tmp/runagent-help-${width}.png` });
        await helpToggle.press('Escape');
        assert.equal(await helpPanel.isVisible(), false);
        assert.equal(await helpToggle.getAttribute('aria-expanded'), 'false');
        if (width === 390) {
          assert.equal((await dialog.boundingBox()).width, 390);
          await page.setViewportSize({ width: 320, height: 600 });
          await assertComposerLayout(dialog);
          await assertSingleToolRow(dialog);
          assert.ok(
            await dialog.evaluate(
              (element) => element.scrollWidth <= element.clientWidth
            )
          );
          await page.setViewportSize({ width, height: 844 });
        }
        const composerInput = dialog.getByRole('textbox', { name: '你的问题' });
        await composerInput.fill('出门跑步前要怎么热身？');
        await dialog.screenshot({
          path: `/tmp/runagent-composer-${width}.png`,
        });
        await composerInput.clear();
        assert.equal((await guestSessions()).length, 0);
        await send(dialog, '保存的半马问题', '合成访客回答');
        await dialog
          .getByText('已自动保存在此浏览器', { exact: true })
          .waitFor();
        let records = await guestSessions();
        assert.equal(records.length, 1);
        await page.screenshot({
          path: `/tmp/guest-chat-autosave-${width}.png`,
        });
        const firstId = records[0].id;
        assert.equal(records[0].turns.length, 1);
        assert.equal(records[0].turns[0].requestId, 'mock-chat');
        const readClipboard = () =>
          page.evaluate(() => navigator.clipboard.readText());
        const time = dialog.locator('time').first();
        assert.equal(
          await time.getAttribute('datetime'),
          new Date(records[0].turns[0].askedAt).toISOString()
        );
        assert.match(await time.textContent(), /^今天 \d{2}:\d{2}$/);
        if (width > 640) {
          await page.mouse.move(1, 1);
          assert.equal(
            await time.evaluate((el) => getComputedStyle(el).opacity),
            '0'
          );
          await dialog
            .getByRole('article', { name: '你', exact: true })
            .hover();
          assert.equal(
            await time.evaluate((el) => getComputedStyle(el).opacity),
            '1'
          );
          await page.mouse.move(1, 1);
          await time.focus();
        }
        assert.equal(
          await time.evaluate((el) => getComputedStyle(el).opacity),
          '1'
        );
        await dialog.screenshot({ path: `/tmp/runagent-time-${width}.png` });
        await dialog.getByRole('button', { name: '复制回答' }).click();
        assert.equal(await readClipboard(), '合成访客回答');
        await dialog.getByRole('button', { name: '更多', exact: true }).click();
        await dialog.getByRole('button', { name: '复制请求 ID' }).click();
        assert.equal(await readClipboard(), 'mock-chat');
        const share = dialog.getByRole('button', { name: '分享会话' });
        await share.click();
        const preview = dialog.getByRole('textbox', { name: '会话分享内容' });
        const guestExport = await preview.inputValue();
        assert.match(guestExport, /\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}\] 你/);
        assert.match(guestExport, /保存的半马问题/);
        assert.match(guestExport, /合成访客回答/);
        assert.match(guestExport, /天气依据[\s\S]*天气暂不可用。/);
        assert.doesNotMatch(guestExport, /书籍来源/);
        assert.match(guestExport, /requestId: `mock-chat`/);
        await page.screenshot({ path: `/tmp/runagent-share-${width}.png` });
        await dialog.getByRole('button', { name: '复制会话' }).click();
        assert.equal(await readClipboard(), guestExport);
        await share.click();
        if (width === 390) {
          await page.evaluate(() => {
            navigator.clipboard.writeText = () =>
              Promise.reject(
                new DOMException('Copy blocked', 'NotAllowedError')
              );
          });
          await share.click();
          await dialog.getByRole('button', { name: '复制会话' }).click();
          await dialog
            .getByText('复制失败，请手动复制', { exact: true })
            .waitFor();
          assert.deepEqual(
            await preview.evaluate((element) => [
              document.activeElement === element,
              element.selectionStart,
              element.selectionEnd,
            ]),
            [true, 0, guestExport.length]
          );
          await page.evaluate(() => {
            delete navigator.clipboard.writeText;
          });
          await share.click();
        }
        await send(dialog, '第一段继续聊', '合成访客回答');
        records = await guestSessions();
        assert.equal(records.length, 1);
        assert.equal(records[0].id, firstId);
        assert.equal(records[0].turns.length, 2);
        await page.reload();

        dialog = await open();
        assert.equal(
          await dialog
            .getByRole('article', { name: '你', exact: true })
            .count(),
          0
        );
        assert.equal(
          await dialog.getByText('合成访客回答', { exact: true }).count(),
          0
        );
        await send(dialog, '刷新后的新问题', '合成访客回答');
        assert.equal(guestRequests.at(-1).history, undefined);
        records = await guestSessions();
        assert.equal(records.length, 2);
        assert.equal(
          records.find((entry) => entry.id === firstId).turns.length,
          2
        );
        await dialog.getByText('历史对话', { exact: true }).click();
        await dialog
          .getByRole('button', { name: '保存的半马问题', exact: true })
          .click();
        await dialog.getByText('第一段继续聊', { exact: true }).waitFor();
        assert.equal(
          await dialog
            .getByRole('button', { name: '更多', exact: true })
            .count(),
          2
        );
        await dialog.getByText(/2026-12-20.*暂无预报/).waitFor();
        await dialog.getByRole('button', { name: '分享本轮' }).last().click();
        const single = await dialog.getByLabel('单轮分享内容').inputValue();
        assert.match(single, /第一段继续聊/);
        assert.match(single, /《合成跑步指南》 · 周末训练/);
        assert.match(single, /深圳 · Asia\/Shanghai/);
        assert.match(single, /2026-12-19.*10.*18.*0%.*12 km\/h/);
        assert.match(single, /2026-12-20.*暂无预报/);
        assert.match(single, /Open-Meteo/);
        assert.doesNotMatch(single, /天气暂不可用/);
        assert.doesNotMatch(single, /保存的半马问题|会话 ID/);
        await dialog.getByRole('button', { name: '复制本轮' }).click();
        assert.equal(await readClipboard(), single);
        await dialog.getByRole('button', { name: '分享会话' }).click();
        assert.match(
          await dialog.getByLabel('会话分享内容').inputValue(),
          /保存的半马问题/
        );
        await dialog.getByRole('button', { name: '分享会话' }).click();
        await send(dialog, '接着问访客问题', '合成访客回答');
        assert.deepEqual(guestRequests.at(-1).history, [
          { role: 'user', content: '保存的半马问题' },
          { role: 'assistant', content: '合成访客回答' },
          { role: 'user', content: '第一段继续聊' },
          { role: 'assistant', content: '合成访客回答' },
        ]);
        assert.equal(
          (await guestSessions()).find((entry) => entry.id === firstId).turns
            .length,
          3
        );

        await dialog
          .getByRole('button', { name: '新对话', exact: true })
          .click();
        await dialog
          .getByRole('checkbox', { name: '临时对话（不保存）', exact: true })
          .check();
        await helpToggle.click();
        await helpPanel.getByText(/^刷新后不会保留/).waitFor();
        await helpToggle.click();
        await send(dialog, '临时问题', '合成访客回答');
        await dialog
          .getByText('临时对话，仅保留在本页。', { exact: true })
          .waitFor();
        await assertSingleToolRow(dialog);
        assert.equal((await guestSessions()).length, 2);
        await send(dialog, '临时对话也可以续聊', '合成访客回答');
        assert.deepEqual(guestRequests.at(-1).history, [
          { role: 'user', content: '临时问题' },
          { role: 'assistant', content: '合成访客回答' },
        ]);
        assert.equal((await guestSessions()).length, 2);
        await page.reload();
        dialog = await open();
        assert.equal(
          await dialog
            .getByRole('checkbox', { name: '临时对话（不保存）', exact: true })
            .isChecked(),
          false
        );
        await dialog.getByLabel('你的问题').fill('失败的访客问题');
        await dialog.getByRole('button', { name: '发送', exact: true }).click();
        await dialog.getByRole('alert').waitFor();
        assert.ok((await dialog.getByRole('alert').boundingBox()).height < 100);
        await dialog
          .getByRole('button', { name: '复制 requestId guest-failed' })
          .click();
        assert.equal(await readClipboard(), 'guest-failed');
        await dialog.getByRole('button', { name: '分享会话' }).click();
        const failureExport = await dialog
          .getByRole('textbox', { name: '会话分享内容' })
          .inputValue();
        assert.match(failureExport, /失败的访客问题/);
        assert.match(failureExport, /requestId: `guest-failed`/);
        assert.doesNotMatch(failureExport, /internal details/);
        assert.equal((await guestSessions()).length, 2);
        await dialog
          .getByRole('button', { name: '新对话', exact: true })
          .click();

        await dialog.getByLabel('你的问题').fill('等待中的访客问题');
        await dialog.getByRole('button', { name: '发送', exact: true }).click();
        await bounded(guestReplyStarted);
        await dialog
          .getByRole('button', { name: '取消等待', exact: true })
          .click();
        releaseGuestReply();
        await bounded(guestReplyFinished);
        assert.equal((await guestSessions()).length, 2);
        assert.equal(
          await dialog.getByText('迟到的访客回答', { exact: true }).count(),
          0
        );
        await dialog
          .getByRole('button', { name: '新对话', exact: true })
          .click();

        // Fail only IndexedDB writes: real history reads and the UI remain active.
        await page.evaluate(() => {
          for (const name of ['add', 'put']) {
            const original = IDBObjectStore.prototype[name];
            IDBObjectStore.prototype[name] = function (...args) {
              if (window.failGuestWrites && this.name === 'conversations')
                throw new DOMException(
                  'Synthetic quota failure',
                  'QuotaExceededError'
                );
              return original.apply(this, args);
            };
          }
          window.failGuestWrites = true;
        });
        await send(dialog, '存储失败时的问题', '合成访客回答');
        await dialog.getByText('尚未保存在此浏览器', { exact: true }).waitFor();
        await assertSingleToolRow(dialog);
        assert.equal((await guestSessions()).length, 2);
        const beforeRetry = guestRequests.length;
        await page.evaluate(() => {
          window.failGuestWrites = false;
        });
        await dialog
          .getByRole('button', { name: '重试保存', exact: true })
          .click();
        await dialog
          .getByText('已自动保存在此浏览器', { exact: true })
          .waitFor();
        assert.equal(guestRequests.length, beforeRetry);
        records = await guestSessions();
        assert.equal(records.length, 3);
        const recoveredId = records.find(
          (entry) => entry.title === '存储失败时的问题'
        ).id;

        await page.evaluate(() => {
          window.failGuestWrites = true;
        });
        await send(dialog, '追加保存失败的问题', '合成访客回答');
        await send(dialog, '保存暂停后继续问', '合成访客回答');
        records = await guestSessions();
        assert.equal(records.length, 3);
        assert.equal(
          records.find((entry) => entry.id === recoveredId).turns.length,
          1
        );
        await page.evaluate(() => {
          window.failGuestWrites = false;
        });
        await dialog
          .getByRole('button', { name: '重试保存', exact: true })
          .click();
        await dialog
          .getByText('已自动保存在此浏览器', { exact: true })
          .waitFor();
        records = await guestSessions();
        assert.equal(
          records.length,
          3,
          'retry must update the original session, not duplicate it'
        );
        assert.deepEqual(
          records
            .find((entry) => entry.id === recoveredId)
            .turns.map((turn) => turn.question),
          ['存储失败时的问题', '追加保存失败的问题', '保存暂停后继续问']
        );

        // Simulate another tab deleting the active record without touching this Hook.
        await page.evaluate(async (id) => {
          const database = await new Promise((resolve) => {
            const request = indexedDB.open('watson-running-guest-chat', 1);
            request.onsuccess = () => resolve(request.result);
          });
          try {
            await new Promise((resolve, reject) => {
              const tx = database.transaction('conversations', 'readwrite');
              tx.objectStore('conversations').delete(id);
              tx.oncomplete = resolve;
              tx.onabort = () => reject(tx.error);
            });
          } finally {
            database.close();
          }
        }, recoveredId);
        await send(dialog, '外部删除后继续问', '合成访客回答');
        await dialog
          .getByText('原记录已清除或更新，本次回答暂留在当前对话。', {
            exact: true,
          })
          .waitFor();
        await send(dialog, '不要自动重建被删除的历史', '合成访客回答');
        assert.equal((await guestSessions()).length, 2);

        await dialog
          .getByRole('button', { name: '另存为新对话', exact: true })
          .waitFor();
        const beforeCopy = guestRequests.length;
        await dialog
          .getByRole('button', { name: '另存为新对话', exact: true })
          .click();
        await dialog
          .getByText('已自动保存在此浏览器', { exact: true })
          .waitFor();
        records = await guestSessions();
        assert.equal(records.length, 3);
        const copyId = records.find(
          (entry) => entry.title === '存储失败时的问题'
        ).id;
        assert.notEqual(copyId, recoveredId);
        assert.equal(guestRequests.length, beforeCopy);

        // Hold a real transaction to exercise closing during an in-flight local save.
        await page.evaluate(async () => {
          const database = await new Promise((resolve) => {
            const request = indexedDB.open('watson-running-guest-chat', 1);
            request.onsuccess = () => resolve(request.result);
          });
          const transaction = database.transaction(
            'conversations',
            'readwrite'
          );
          const store = transaction.objectStore('conversations');
          window.holdGuestHistory = true;
          function keepAlive() {
            const request = store.get('synthetic-lock');
            request.onsuccess = () => {
              if (window.holdGuestHistory) keepAlive();
            };
          }
          keepAlive();
          transaction.oncomplete = () => database.close();
        });
        try {
          await send(dialog, '保存期间先关闭面板', '合成访客回答');
          await dialog
            .getByText('正在保存至此浏览器…', { exact: true })
            .waitFor();
          await dialog
            .getByRole('button', { name: '关闭聊天', exact: true })
            .click();
          dialog = await open();
          await dialog
            .getByText('保存期间先关闭面板', { exact: true })
            .waitFor();
        } finally {
          await page.evaluate(() => {
            window.holdGuestHistory = false;
          });
        }
        await dialog
          .getByText('已自动保存在此浏览器', { exact: true })
          .waitFor();
        await send(dialog, '重开面板后接着问', '合成访客回答');
        records = await guestSessions();
        assert.equal(records.length, 3);
        assert.equal(
          records.find((entry) => entry.id === copyId).turns.at(-1).question,
          '重开面板后接着问'
        );

        await dialog.getByText('历史对话', { exact: true }).click();
        await dialog
          .getByRole('button', { name: '保存的半马问题', exact: true })
          .click();
        const other = await page.context().newPage();
        other.setDefaultTimeout(6000);
        other.on('pageerror', (error) => errors.push(error.message));
        try {
          await other.goto(origin);
          await other
            .getByRole('button', { name: 'AI 跑步助手', exact: true })
            .click();
          const otherDialog = other.getByRole('dialog', {
            name: 'AI 跑步助手',
          });
          await otherDialog.getByText('历史对话', { exact: true }).click();
          await otherDialog
            .getByRole('button', { name: '保存的半马问题', exact: true })
            .click();
          await otherDialog
            .getByRole('region', { name: '对话消息' })
            .getByText('接着问访客问题', { exact: true })
            .waitFor();
          await otherDialog.getByLabel('你的问题').fill('另一标签更新后的续聊');
          await otherDialog
            .getByRole('button', { name: '发送', exact: true })
            .click();
          await otherDialog
            .getByText('已自动保存在此浏览器', { exact: true })
            .waitFor();
          await other.waitForFunction(
            () => document.querySelector('#runagent-question').value === ''
          );
          await otherDialog
            .getByText('已自动保存在此浏览器', { exact: true })
            .waitFor();
          await send(dialog, '旧标签的冲突续聊', '合成访客回答');
          await dialog
            .getByRole('button', { name: '另存为新对话', exact: true })
            .waitFor();
          await assertSingleToolRow(dialog);
          await send(dialog, '冲突后继续也不能覆盖', '合成访客回答');
          records = await guestSessions();
          assert.equal(records.length, 3);
          assert.equal(
            records.find((entry) => entry.id === firstId).turns.at(-1).question,
            '另一标签更新后的续聊'
          );
        } finally {
          await other.close();
        }

        await dialog.getByText('站主访问', { exact: true }).click();
        await dialog.getByLabel('访问令牌').fill(ownerToken);
        assert.equal(
          await dialog.getByText('合成访客回答', { exact: true }).count(),
          0
        );
        await send(dialog, '站主的半马问题', '合成站主回答');
        assert.equal(ownerHistory.size, 1);
        await page.reload();

        dialog = await open();
        await dialog.getByText('站主访问', { exact: true }).click();
        await dialog.getByLabel('访问令牌').fill(ownerToken);
        await dialog.getByText('历史对话', { exact: true }).click();
        await dialog
          .getByRole('button', { name: '站主的半马问题', exact: true })
          .click();
        await dialog.getByText('合成站主回答', { exact: true }).waitFor();
        assert.equal(
          await dialog.locator('time').first().getAttribute('datetime'),
          new Date(ownerRequests[0].askedAt).toISOString()
        );
        await dialog.getByRole('button', { name: '更多', exact: true }).click();
        await dialog.getByRole('button', { name: '复制请求 ID' }).click();
        assert.equal(await readClipboard(), 'owner-1');
        await dialog.getByRole('button', { name: '分享会话' }).click();
        const ownerExport = await dialog
          .getByRole('textbox', { name: '会话分享内容' })
          .inputValue();
        assert.match(ownerExport, /站主的半马问题/);
        assert.match(ownerExport, /requestId: `owner-1`/);
        assert.ok(!ownerExport.includes(ownerToken));
        await send(dialog, '站主续聊', '合成站主回答');
        assert.equal([...ownerHistory.values()][0].length, 2);

        loseOwnerResponse = true;
        await dialog
          .getByRole('textbox', { name: '你的问题' })
          .fill('网络中断后重试');
        await dialog.getByRole('button', { name: '发送', exact: true }).click();
        await dialog
          .getByRole('alert')
          .getByText('连接失败，请稍后重试。')
          .waitFor();
        await dialog.getByRole('button', { name: '重试', exact: true }).click();
        await page.waitForFunction(
          () => document.querySelector('#runagent-question').value === ''
        );
        assert.deepEqual(ownerRequests.at(-1), ownerRequests.at(-2));
        assert.equal([...ownerHistory.values()][0].length, 3);

        await dialog
          .getByRole('textbox', { name: '你的问题' })
          .fill('晚到的站主回答');
        await dialog.getByRole('button', { name: '发送', exact: true }).click();
        const finishReply = await heldReply;
        await dialog
          .getByRole('button', { name: '站主访问', exact: true })
          .click();
        await dialog.getByRole('button', { name: '退出站主模式' }).click();
        await finishReply().catch(() => {});
        assert.equal(await dialog.getByText('晚到的私有内容').count(), 0);
        assert.equal(
          await dialog.getByText('合成站主回答', { exact: true }).count(),
          0
        );
        await dialog.getByText('历史对话', { exact: true }).click();
        page.once('dialog', (confirmation) => confirmation.accept());
        await dialog.getByRole('button', { name: '清空本机历史' }).click();
        await dialog.getByText('暂无历史对话').waitFor();
        assert.equal(ownerHistory.size, 1);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });
  }
});

test('Classic keeps long answers readable on a short desktop viewport', async (t) => {
  process.env.VITE_RUN_AGENT_PUBLIC_API = 'true';
  process.env.VITE_RUN_AGENT_CHAT_HISTORY = 'true';
  const vite = await createServer({
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => vite.close());
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const browser = await chromium.launch();
  t.after(() => browser.close());

  const page = await browser.newPage({
    viewport: { width: 1390, height: 744 },
    colorScheme: 'dark',
  });
  page.setDefaultTimeout(6000);
  const paragraphs = Array.from(
    { length: 24 },
    (_, index) =>
      `第${index + 1}段。长跑训练应按体感调整强度，安排容易恢复的距离，并结合天气条件安排补给。`
  );
  let releaseReply;
  const pendingReply = new Promise((resolve) => {
    releaseReply = resolve;
  });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/src/static/activities.json' && !url.search)
      return route.fulfill({ json: [] });
    if (url.pathname === '/api/visitor-city')
      return route.fulfill({ json: { city: '深圳' } });
    if (url.pathname === '/api/v1/chat') {
      const isFollowUp =
        route.request().postDataJSON().message === '这条回答先等一下';
      if (isFollowUp) await pendingReply;
      return route.fulfill({
        json: {
          requestId: 'long-answer',
          content: isFollowUp
            ? '后续训练建议已就绪。'
            : paragraphs.join('\n\n'),
        },
      });
    }
    return route.continue();
  });

  await page.goto(origin);
  await page.getByRole('button', { name: 'AI 跑步助手' }).click();
  const dialog = page.getByRole('dialog', { name: 'AI 跑步助手' });
  const transcript = dialog.getByRole('region', { name: '对话消息' });
  const question = dialog.getByLabel('你的问题');
  const weather = dialog.getByRole('button', { name: /^天气设置/ });
  assert.equal(await dialog.getByLabel('出跑城市').isVisible(), false);
  await weather.click();
  await dialog.getByLabel('出跑城市').fill('上海');
  await weather.click();
  assert.equal(await dialog.getByLabel('出跑城市').isVisible(), false);

  await question.fill('给我一段完整的训练建议');
  await question.press('End');
  await question.press('Shift+Enter');
  await question.pressSequentially('可以分几段。');
  assert.match(await question.inputValue(), /\n可以分几段。$/);
  await question.press('Enter');
  const answer = dialog.getByRole('article', { name: '助手' });
  const opening = answer.getByText(paragraphs[0], { exact: true });
  await opening.waitFor();
  const compact = await dialog.boundingBox();
  const reading = await transcript.boundingBox();
  const first = await opening.boundingBox();
  assert.ok(compact.width >= 740 && compact.width <= 760);
  assert.ok(reading.height >= 420, `reading area was ${reading.height}px`);
  t.diagnostic(
    `Collapsed tools leave ${reading.height}px for reading at 1390 × 744`
  );
  assert.ok(
    first.y >= reading.y && first.y + first.height <= reading.y + reading.height
  );

  const middle = answer.getByText(paragraphs[10], { exact: true });
  await middle.evaluate((element) =>
    element.scrollIntoView({ block: 'start' })
  );
  await question.fill('这一条草稿需要保留');
  await dialog.getByRole('button', { name: '最大化', exact: true }).click();
  assert.equal((await dialog.boundingBox()).width, 1390);
  assert.equal(await question.inputValue(), '这一条草稿需要保留');
  const expandedReading = await transcript.boundingBox();
  const expandedMiddle = await middle.boundingBox();
  assert.ok(Math.abs(expandedMiddle.y - expandedReading.y) < 70);
  await dialog.getByRole('button', { name: '还原侧栏', exact: true }).click();
  assert.equal((await dialog.boundingBox()).width, compact.width);
  assert.equal(await question.inputValue(), '这一条草稿需要保留');
  await dialog.getByRole('button', { name: '查看最新消息' }).click();
  const remaining = await transcript.evaluate(
    (element) => element.scrollHeight - element.scrollTop - element.clientHeight
  );
  assert.ok(remaining < 4);

  await question.fill('这条回答先等一下');
  await dialog.getByRole('button', { name: '发送', exact: true }).click();
  await dialog.getByRole('button', { name: '取消等待' }).waitFor();
  try {
    await middle.evaluate((element) =>
      element.scrollIntoView({ block: 'start' })
    );
    await dialog.getByRole('button', { name: '查看最新消息' }).waitFor();
    const before = await transcript.evaluate((element) => element.scrollTop);
    releaseReply();
    await dialog.getByText('后续训练建议已就绪。', { exact: true }).waitFor();
    assert.ok(
      Math.abs(
        (await transcript.evaluate((element) => element.scrollTop)) - before
      ) < 4
    );
  } finally {
    releaseReply();
  }
});

test('shows SSE drafts before completion and discards them on cancellation', async (t) => {
  process.env.VITE_RUN_AGENT_PUBLIC_API = 'true';
  process.env.VITE_RUN_AGENT_CHAT_HISTORY = 'true';
  let activeReply;
  const vite = await createServer({
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0 },
    plugins: [
      {
        name: 'synthetic-chat-stream',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (req.url !== '/api/v1/chat' || req.method !== 'POST')
              return next();
            req.resume();
            res.writeHead(200, {
              'Content-Type': 'text/event-stream;charset=UTF-8',
              'X-Request-Id': 'synthetic-stream',
            });
            res.write('event: delta\ndata: {"text":"未完成的回答"}\n\n');
            activeReply = res;
          });
        },
      },
    ],
  });
  t.after(() => {
    activeReply?.destroy();
    return vite.close();
  });
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const browser = await chromium.launch();
  t.after(() => browser.close());

  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/src/static/activities.json' && !url.search)
      return route.fulfill({ json: [] });
    if (url.pathname === '/api/visitor-city')
      return route.fulfill({ json: { city: null } });
    return route.continue();
  });

  await page.goto(origin);
  await page
    .getByRole('button', { name: 'AI 跑步助手' })
    .click({ timeout: 45_000 });
  const dialog = page.getByRole('dialog', { name: 'AI 跑步助手' });
  const input = dialog.getByRole('textbox', { name: '你的问题' });
  const send = dialog.getByRole('button', { name: '发送', exact: true });
  const partial = dialog.getByText('未完成的回答', { exact: true });
  const completed = dialog.getByText('完整回答', { exact: true });

  await input.fill('第一条问题');
  await send.click();
  await partial.waitFor();
  assert.equal(await completed.isVisible(), false);
  assert.equal(
    await dialog.getByText('已自动保存在此浏览器', { exact: true }).isVisible(),
    false
  );
  const disconnected = new Promise((resolve) =>
    activeReply.once('close', resolve)
  );
  await dialog.getByRole('button', { name: '取消等待' }).click();
  await partial.waitFor({ state: 'hidden' });
  await bounded(disconnected);
  assert.equal(await input.inputValue(), '第一条问题');

  await input.fill('第二条问题');
  await send.click();
  await partial.waitFor();
  activeReply.end(
    'event: done\ndata: {"content":"**完整回答**","requestId":"synthetic-stream"}\n\n'
  );
  await completed.waitFor();
  await partial.waitFor({ state: 'hidden' });
  assert.equal(await completed.evaluate((node) => node.tagName), 'STRONG');
  await dialog.getByText('已自动保存在此浏览器', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
});

test('podiums keep ranks and citations when images are blocked or unavailable', async (t) => {
  process.env.VITE_RUN_AGENT_PUBLIC_API = 'true';
  const vite = await createServer({
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => vite.close());
  await vite.listen();
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(6000);
  const article = 'https://www.xkb.com.cn/articleDetail/123';
  const image =
    'https://cdn.xkb.com.cn/webpic/W0202701/W020270101/W020270101123456789012.jpg';
  const fetched = [];
  const report = [
    '2027-01-01 青溪女子半程马拉松成绩（公开报道，完整官方榜单待核实）',
    '',
    '- 总榜第一名：林甲，1:14:23（净成绩） 〔1〕 ![赛报照片·林甲](' +
      image +
      ')',
    '- 总榜第二名：王乙，1:16:35 〔1〕 ![赛报照片·王乙](' +
      image.replace('12.jpg', '13.jpg') +
      ')',
    '- 总榜第三名：周丙，1:17:10 〔1〕 ![赛报照片·周丙](' +
      image +
      '?tracker=1)',
    '',
    '来源 〔1〕[www.xkb.com.cn](<' + article + '>)',
    '',
    '![tracking](https://invalid.example/pixel)',
  ].join('\n');
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      if (
        url.hostname === 'cdn.xkb.com.cn' ||
        url.hostname === 'invalid.example'
      ) {
        fetched.push(url.href);
        assert.equal(route.request().headers().referer, undefined);
        if (url.href === image)
          return route.fulfill({
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>',
          });
      }
      return route.abort();
    }
    if (url.pathname === '/src/static/activities.json' && !url.search)
      return route.fulfill({ json: [] });
    if (url.pathname === '/api/visitor-city')
      return route.fulfill({ json: { city: '深圳' } });
    if (url.pathname === '/api/v1/chat')
      return route.fulfill({
        json: {
          requestId: 'test',
          content:
            route.request().postDataJSON().message === '官方排名'
              ? '青溪半程官方领奖台（2027-01-01）\n\n女子组\n- 第 1 名 林甲 1:14:23 · 中国'
              : report,
        },
      });
    return route.continue();
  });
  await page.goto(origin);
  await page.getByRole('button', { name: 'AI 跑步助手' }).click();
  const dialog = page.getByRole('dialog', { name: 'AI 跑步助手' });
  async function send(question) {
    await dialog.getByRole('textbox', { name: '你的问题' }).fill(question);
    await dialog.getByRole('button', { name: '发送', exact: true }).click();
  }
  await send('青溪女子半程马拉松排名');
  const answer = dialog.getByRole('article', { name: '助手' }).first();
  await answer.getByText('周丙', { exact: true }).waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector('img[alt="林甲的赛报照片"]')?.naturalWidth > 0 &&
      !document.querySelector('img[alt="王乙的赛报照片"]')
  );
  assert.equal(await answer.locator('img').count(), 1);
  assert.equal(
    await answer
      .getByRole('link', { name: '查看林甲的赛报原文' })
      .getAttribute('href'),
    article
  );
  assert.deepEqual(fetched.sort(), [image, image.replace('12.jpg', '13.jpg')]);
  assert.match(await answer.innerText(), /1:16:35/);
  assert.ok(
    await answer.evaluate(
      (element) => element.scrollWidth <= element.clientWidth
    )
  );
  await send('官方排名');
  const verified = dialog.getByRole('article', { name: '助手' }).nth(1);
  await verified.getByText('冠军', { exact: true }).waitFor();
  assert.match(await verified.innerText(), /中国/);
  assert.equal(await verified.locator('img').count(), 0);
});
