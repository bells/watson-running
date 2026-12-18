import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { tsModule } from './ts-loader.mjs';

const { CHAT_TIMEOUT_MS, requestChat } = await import(
  tsModule(new URL('../src/core/services/runAgentChat.ts', import.meta.url))
);

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});
const signal = () => new AbortController().signal;
const rejectsKind = (promise, kind) =>
  assert.rejects(promise, (error) => error.kind === kind);

// Stub only the HTTP boundary: these tests never contact a model or local backend.
test('sends only the trimmed question to the same-origin endpoint', async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/chat');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), { message: '一周跑几次？' });
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    return Response.json({ content: '**每周三次**\n\n循序渐进。' });
  };
  assert.deepEqual(await requestChat({ message: ' 一周跑几次？ ' }, signal()), {
    content: '**每周三次**\n\n循序渐进。',
  });
  assert.equal(CHAT_TIMEOUT_MS, 60_000);
});

test('rejects blank and oversized input without fetch', async () => {
  globalThis.fetch = () => {
    assert.fail('must not send');
  };
  for (const message of [' \n ', 'x'.repeat(4001)]) {
    await rejectsKind(requestChat({ message }, signal()), 'input');
  }
});

test('private chat sends the access token only in the header and validates the v1 response', async () => {
  const token = 'a'.repeat(48);
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/v1/chat');
    assert.equal(options.headers.Authorization, `Bearer ${token}`);
    assert.deepEqual(JSON.parse(options.body), { message: 'test' });
    return Response.json({ content: 'answer', requestId: 'request-1' });
  };
  assert.deepEqual(
    await requestChat({ message: 'test' }, signal(), undefined, token),
    {
      content: 'answer',
      requestId: 'request-1',
    }
  );
  globalThis.fetch = async () => Response.json({ content: 'answer' });
  await rejectsKind(
    requestChat({ message: 'test' }, signal(), undefined, token),
    'invalid'
  );
});

test('rejects non-2xx without exposing the response body or retrying', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response('private stack', { status: 500 });
  };
  await assert.rejects(
    requestChat({ message: 'test' }, signal()),
    (error) => error.kind === 'http' && !error.message.includes('private')
  );
  assert.equal(calls, 1);
});

test('keeps a versioned error request ID and uses safe error text', async () => {
  const request = () =>
    requestChat({ message: 'test' }, signal(), undefined, undefined, true);
  globalThis.fetch = async () =>
    Response.json(
      { requestId: 'chat-rate-limited', message: 'internal details' },
      { status: 429 }
    );
  await assert.rejects(request(), {
    kind: 'rateLimited',
    requestId: 'chat-rate-limited',
    message: '请求过于频繁，请等几秒再试。',
  });

  globalThis.fetch = async () =>
    new Response('bad gateway', {
      status: 502,
      headers: { 'X-Request-Id': 'chat-proxy-error' },
    });
  await assert.rejects(request(), {
    kind: 'http',
    requestId: 'chat-proxy-error',
  });

  globalThis.fetch = async () =>
    Response.json({ requestId: 'invalid id\n' }, { status: 500 });
  await assert.rejects(request(), { kind: 'http', requestId: undefined });
});

test('validates JSON and content shape', async () => {
  for (const data of [
    null,
    {},
    { content: 12 },
    { content: '' },
    { content: '  ' },
    ['answer'],
  ]) {
    globalThis.fetch = async () => Response.json(data);
    await rejectsKind(requestChat({ message: 'test' }, signal()), 'invalid');
  }
  globalThis.fetch = async () => new Response('not json');
  await rejectsKind(requestChat({ message: 'test' }, signal()), 'invalid');
});

test('maps connection failures to a safe error', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('network internals');
  };
  await rejectsKind(requestChat({ message: 'test' }, signal()), 'network');
});

function waitingFetch(_url, { signal: requestSignal }) {
  return new Promise((_resolve, reject) => {
    if (requestSignal.aborted) return reject(requestSignal.reason);
    requestSignal.addEventListener(
      'abort',
      () => reject(requestSignal.reason),
      { once: true }
    );
  });
}

test('timeout aborts the HTTP request', async () => {
  globalThis.fetch = waitingFetch;
  await rejectsKind(requestChat({ message: 'test' }, signal(), 10), 'timeout');
});

test('timeout covers a stalled response body too', async () => {
  globalThis.fetch = async (url, options) => ({
    ok: true,
    json: () => waitingFetch(url, options),
  });
  await rejectsKind(requestChat({ message: 'test' }, signal(), 10), 'timeout');
});

test('explicit cancellation and already cancelled requests are distinguished', async () => {
  globalThis.fetch = waitingFetch;
  const controller = new AbortController();
  const pending = requestChat({ message: 'test' }, controller.signal);
  controller.abort();
  await rejectsKind(pending, 'cancelled');
  await rejectsKind(
    requestChat({ message: 'test' }, controller.signal),
    'cancelled'
  );
});

test('visitor chat keeps the versioned URL and renders server-provided evidence', async (t) => {
  const context = { city: '上海', runningAt: '2026-11-21T07:00' };
  const evidence = {
    knowledge: { status: 'READY', sources: [{ title: '训练资料' }] },
    weather: {
      status: 'READY',
      city: '上海',
      timezone: 'Asia/Shanghai',
      validAt: '2026-11-21T07:00',
      temperatureC: 18,
    },
  };
  const answer = { requestId: 'chat-public', content: '适度热身。', evidence };
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json(answer)
  );
  const message = '早上跑步应该怎么热身？';
  assert.deepEqual(
    await requestChat(
      { message, context },
      signal(),
      undefined,
      undefined,
      true
    ),
    answer
  );
  const [[url, options]] = fetch.mock.calls.map((call) => call.arguments);
  assert.equal(url, '/api/v1/chat');
  assert.equal(new Headers(options.headers).has('authorization'), false);
  assert.deepEqual(JSON.parse(options.body), { message, context });
});

test('shows SSE deltas before the terminal response across UTF-8 chunk boundaries', async () => {
  let stream;
  const bytes = new TextEncoder().encode(
    ': connected\r\n\r\nevent: delta\r\ndata: {"text":"你好"}\r\n\r\n'
  );
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/v1/chat');
    assert.match(options.headers.Accept, /text\/event-stream/);
    return new Response(
      new ReadableStream({
        start(controller) {
          stream = controller;
          for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        },
      }),
      {
        headers: {
          'Content-Type': 'text/event-stream;charset=UTF-8',
          'X-Request-Id': 'req-stream',
        },
      }
    );
  };
  const deltas = [];
  const answer = await requestChat(
    { message: '你好' },
    signal(),
    undefined,
    undefined,
    true,
    (text) => {
      deltas.push(text);
      stream.enqueue(
        new TextEncoder().encode(
          'event: done\ndata: {"content":"你好，跑者","requestId":"req-stream"}\n\n'
        )
      );
      stream.close();
    }
  );
  assert.deepEqual(deltas, ['你好']);
  assert.deepEqual(answer, { content: '你好，跑者', requestId: 'req-stream' });
});

test('rejects incomplete streams and maps terminal errors without accepting partial output', async () => {
  for (const [tail, kind] of [
    ['', 'invalid'],
    [
      'event: error\ndata: {"status":429,"code":"RATE_LIMITED","requestId":"req-stream"}\n\n',
      'rateLimited',
    ],
  ]) {
    globalThis.fetch = async () =>
      new Response('event: delta\ndata: {"text":"草稿"}\n\n' + tail, {
        headers: {
          'Content-Type': 'text/event-stream',
          'X-Request-Id': 'req-stream',
        },
      });
    await assert.rejects(
      requestChat(
        { message: 'hello' },
        signal(),
        undefined,
        undefined,
        true,
        () => {}
      ),
      (error) => error.kind === kind && error.requestId === 'req-stream'
    );
  }
});

test('question times use Beijing calendar boundaries and omit unknown timestamps', async () => {
  const { questionTime } = await import(
    tsModule(new URL('../src/core/chatTime.ts', import.meta.url))
  );
  const midnight = Date.parse('2026-12-31T16:00:00Z');
  assert.equal(questionTime(midnight), '2027-01-01 00:00');
  assert.equal(questionTime(midnight, midnight), '今天 00:00');
  assert.equal(questionTime(midnight - 1, midnight), '昨天 23:59');
  const summer = Date.parse('2026-08-09T07:38:00Z');
  assert.equal(questionTime(summer, midnight - 1), '8月9日 15:38');
  assert.equal(questionTime(summer, midnight), '2026年8月9日 15:38');
  for (const value of [
    undefined,
    null,
    0,
    -1,
    1.5,
    Infinity,
    '123',
    253402300800000,
  ]) {
    assert.equal(questionTime(value, midnight), '');
  }
});

test('weather and book summaries include only requested public evidence', async () => {
  const { evidenceSections } = await import(
    tsModule(new URL('../src/core/runningEvidenceDisplay.ts', import.meta.url))
  );
  const { readRunningEvidence } = await import(
    tsModule(
      new URL('../src/core/services/runAgentEvidence.ts', import.meta.url)
    )
  );
  assert.deepEqual(evidenceSections(), []);
  assert.deepEqual(
    evidenceSections({
      weather: { status: 'NOT_REQUESTED' },
      knowledge: { status: 'NOT_REQUESTED', sources: [] },
    }),
    []
  );
  assert.deepEqual(
    evidenceSections(
      readRunningEvidence({
        weather: { status: 'NO_MATCH', city: 'hidden' },
        knowledge: { status: 'NO_MATCH', sources: [] },
      })
    ).map((section) => section.summary),
    ['书库暂无匹配依据。', '没有对应地点或时段的天气。']
  );
  const [hourly] = evidenceSections(
    readRunningEvidence({
      weather: {
        status: 'READY',
        city: '深圳',
        validAt: '2026-12-19T07:00',
        timezone: 'Asia/Shanghai',
        precipitationProbability: 0,
        windKph: 0,
        temperatureC: 12,
        failure: 'internal',
        latitude: 1,
      },
    })
  );
  assert.equal(hourly.summary, '深圳 · 2026-12-19 07:00 · Asia/Shanghai');
  assert.deepEqual(hourly.metrics, [
    ['气温', '12 °C'],
    ['降水概率', '0%'],
    ['风速', '0 km/h'],
  ]);
  assert.doesNotMatch(JSON.stringify(hourly), /internal|latitude/);
  const day = {
    date: '2026-12-19',
    minTemperatureC: 0,
    maxWindKph: -3,
    maxPrecipitationProbability: 120,
  };
  const readDays = (dailyForecasts) =>
    readRunningEvidence({ weather: { status: 'READY', dailyForecasts } })
      .weather.dailyForecasts;
  assert.deepEqual(readDays([day]), [{ date: day.date, minTemperatureC: 0 }]);
  assert.equal(readDays([{ date: '2026-02-31' }]), undefined);
  assert.equal(readDays([day, day]), undefined);
});
