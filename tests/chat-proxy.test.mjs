import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { POST as chat } from '../api/v1/chat.js';
import { POST as turn } from '../api/v1/conversations/[id]/turns.js';

const id = '00000000-0000-4000-8000-000000000001';
const path = '/api/v1/conversations/' + id + '/turns';
const site = 'https://example.test';
const origin = 'https://run-api.watsonzhu.cn';

test('chat streams without buffering, with only the country hint, and propagates cancellation', async (t) => {
  const events = new TransformStream();
  const abort = new AbortController();
  const stub = t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(events.readable, {
        headers: {
          'Content-Type': 'text/event-stream',
          'X-Request-Id': id,
          'Set-Cookie': 'ignored',
        },
      })
  );
  const response = await chat(
    new Request(site + '/api/v1/chat?ignored=yes', {
      method: 'POST',
      body: '{}',
      signal: abort.signal,
      headers: {
        'X-Vercel-IP-Country': 'jp',
        'X-Vercel-IP-City': 'ignored',
        'X-Forwarded-For': '192.0.2.1',
        cookie: 'ignored',
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
    })
  );
  const [url, options] = stub.mock.calls[0].arguments;
  assert.equal(url, origin + '/api/v1/chat');
  assert.deepEqual(Object.fromEntries(options.headers), {
    'x-vercel-ip-country': 'JP',
    accept: 'text/event-stream',
    'content-type': 'application/json',
  });
  assert.equal(options.redirect, 'error');
  assert.equal(response.headers.get('x-request-id'), id);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.body, events.readable);
  abort.abort();
  assert.ok(options.signal.aborted);
});

test('saved turns retain authorization, body, errors and retry hints, and omit malformed countries', async (t) => {
  const stub = t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response('{}', { status: 429, headers: { 'Retry-After': '4' } })
  );
  const response = await turn(
    new Request(site + path, {
      method: 'POST',
      body: '{"message":"test"}',
      headers: {
        'x-vercel-ip-country': 'CN,US',
        authorization: 'Bearer synthetic',
      },
    })
  );
  const [url, options] = stub.mock.calls[0].arguments;
  assert.equal(url, origin + path);
  assert.equal(options.headers.get('authorization'), 'Bearer synthetic');
  assert.equal(options.headers.has('x-vercel-ip-country'), false);
  assert.equal(await new Response(options.body).text(), '{"message":"test"}');
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '4');
  assert.equal(await response.text(), '{}');
});

test('only chat and valid turn routes reach the upstream and avoid the SPA', async (t) => {
  const stub = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('private');
  });
  const config = JSON.parse(
    readFileSync(new URL('../vercel.json', import.meta.url))
  );
  const pages = config.rewrites.filter(
    (rule) => !rule.destination.startsWith('https://')
  );
  assert.ok(pages.every((rule) => !rule.source.startsWith('/api')));
  assert.ok(
    pages.some(
      (rule) =>
        rule.source === '/summary' && rule.destination === '/summary.html'
    )
  );
  assert.equal(
    (
      await turn(
        new Request(site + '/api/v1/conversations/bad/turns', {
          method: 'POST',
        })
      )
    ).status,
    404
  );
  assert.equal(stub.mock.callCount(), 0);
  const response = await chat(
    new Request(site + '/api/v1/chat', { method: 'POST' })
  );
  assert.equal(response.status, 502);
  assert.equal(await response.text(), '');
});
