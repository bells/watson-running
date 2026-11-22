import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createServer } from 'vite';

test('Classic conversation history restores only saved guest chats and keeps owner history separate', async (t) => {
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
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      try {
        page.setDefaultTimeout(6000);
        const ownerToken = 'a'.repeat(48);
        const ownerHistory = new Map();
        const guestRequests = [];
        const ownerRequests = [];
        let loseOwnerResponse = false;
        let readyHeldReply;
        const heldReply = new Promise((resolve) => {
          readyHeldReply = resolve;
        });
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.route('**/*', async (route) => {
          const url = new URL(route.request().url());
          if (url.origin !== origin) return route.abort();
          if (url.pathname === '/src/static/activities.json' && !url.search)
            return route.fulfill({ json: [] });
          if (url.pathname === '/api/visitor-city')
            return route.fulfill({ json: { city: null } });
          if (url.pathname === '/api/v1/chat') {
            const body = route.request().postDataJSON();
            guestRequests.push(body);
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
        await send(dialog, '临时问题', '合成访客回答');
        await page.reload();
        dialog = await open();
        await dialog.getByText('历史对话', { exact: true }).click();
        await dialog.getByText('暂无历史对话').waitFor();
        await send(dialog, '保存的半马问题', '合成访客回答');
        await dialog.getByRole('button', { name: '保存在此浏览器' }).click();
        await dialog.getByText('已保存在此浏览器', { exact: true }).waitFor();
        await page.reload();

        dialog = await open();
        await dialog.getByText('历史对话', { exact: true }).click();
        await dialog
          .getByRole('button', { name: '保存的半马问题', exact: true })
          .click();
        await dialog.getByText('合成访客回答', { exact: true }).waitFor();
        await send(dialog, '接着问访客问题', '合成访客回答');
        assert.deepEqual(guestRequests.at(-1).history, [
          { role: 'user', content: '保存的半马问题' },
          { role: 'assistant', content: '合成访客回答' },
        ]);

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
        await page.close();
      }
    });
  }
});
