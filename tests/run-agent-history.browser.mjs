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
      });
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
            return route.fulfill({ json: { city: null } });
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
              return route.fulfill({ status: 503, body: 'unavailable' });
            return route.fulfill({
              json: { requestId: 'mock-chat', content: '合成访客回答' },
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
          const { clientTurnId, message, create } = route
            .request()
            .postDataJSON();
          ownerRequests.push({ clientTurnId, id, message, create });
          const saved = ownerHistory
            .get(id)
            ?.find((turn) => turn.id === clientTurnId);
          if (saved) return route.fulfill({ json: saved });
          assert.equal(create, !ownerHistory.has(id));
          const turn = {
            id: clientTurnId,
            question: message,
            answer: '合成站主回答',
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
        await dialog.getByText('自动保存在此浏览器', { exact: true }).waitFor();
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
        await send(dialog, '临时问题', '合成访客回答');
        await dialog
          .getByText('临时对话，仅保留在本页。', { exact: true })
          .waitFor();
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
  await dialog.getByRole('button', { name: '发送', exact: true }).click();
  const answer = dialog.getByRole('article', { name: '助手' });
  const opening = answer.getByText(paragraphs[0], { exact: true });
  await opening.waitFor();
  const compact = await dialog.boundingBox();
  const reading = await transcript.boundingBox();
  const first = await opening.boundingBox();
  assert.ok(compact.width <= 540);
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
