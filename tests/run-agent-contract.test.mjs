import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Reuse the JSON Schema validator shipped with the existing development lint tool.
const require = createRequire(import.meta.url);
const Ajv = createRequire(require.resolve('eslint'))('ajv');
const ajv = new Ajv({ allErrors: true });
const root = new URL('../docs/contracts/runagent-v1/', import.meta.url);
const json = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
ajv.addSchema(json('advice.schema.json'));
const validators = Object.fromEntries(
  [
    'chat-request',
    'chat-response',
    'training-request',
    'training-response',
    'agent-request',
    'agent-response',
    'error',
    'stream-event',
  ].map((name) => [name, ajv.compile(json(`${name}.schema.json`))])
);

function parseFixture(name) {
  const source = readFileSync(new URL(`fixtures/${name}.sse`, root), 'utf8');
  assert.ok(source.endsWith('\n\n'), 'final SSE event needs a blank line');
  return source
    .trim()
    .split(/\n\n/)
    .filter((block) => !block.startsWith(':'))
    .map((block) => {
      const fields = Object.fromEntries(
        block.split('\n').map((line) => {
          const colon = line.indexOf(':');
          return [line.slice(0, colon), line.slice(colon + 1).trim()];
        })
      );
      return { event: fields.event, data: JSON.parse(fields.data) };
    });
}
function verifyStream(events) {
  let terminal = false;
  for (const frame of events) {
    assert.equal(validators['stream-event'](frame), true);
    assert.equal(terminal, false, 'no event after terminal');
    terminal = frame.event === 'done' || frame.event === 'error';
  }
  assert.equal(terminal, true, 'EOF without a terminal event is incomplete');
}

test('proposed JSON payload fixtures conform to schemas', () => {
  for (const name of [
    'chat-request',
    'chat-response',
    'agent-request',
    'agent-response',
    'error',
  ]) {
    assert.equal(
      validators[name](json(`fixtures/${name}.json`)),
      true,
      `${name}: ${ajv.errorsText(validators[name].errors)}`
    );
  }
});
test('requests reject blank, oversize, unsafe IDs and browser activity context', () => {
  for (const message of ['', '   ', 'x'.repeat(4001)])
    assert.equal(validators['chat-request']({ message }), false);
  assert.equal(
    validators['chat-request']({ message: '热身', activities: [] }),
    false
  );
  assert.equal(
    validators['agent-request']({
      message: '热身',
      conversationId: '../private',
    }),
    false
  );
  assert.equal(
    validators['agent-response']({
      ...json('fixtures/agent-response.json'),
      toolCallCount: -1,
    }),
    false
  );
  assert.equal(
    validators.error({
      requestId: 'synthetic',
      code: 'UNREVIEWED_CODE',
      message: 'error',
    }),
    false
  );
});
test('SSE success and error fixtures have ordered events and explicit termination', () => {
  const complete = parseFixture('stream-complete');
  const error = parseFixture('stream-error');
  verifyStream(complete);
  verifyStream(error);
  assert.throws(() => verifyStream(complete.slice(0, 1)));
  assert.throws(() => verifyStream([...complete, complete[0]]));
  assert.throws(() => verifyStream([complete[1], complete[0]]));
  verifyStream([complete[1]]);
  assert.equal(
    validators['stream-event']({
      event: 'error',
      data: { requestId: 'synthetic', message: 'error' },
    }),
    false
  );
});

test('training queries and results match the private v1 contract fixtures', () => {
  for (const kind of ['summary', 'best']) {
    const query = json(`fixtures/training-${kind}-request.json`);
    const result = json(`fixtures/training-${kind}-response.json`);
    assert.equal(validators['training-request'](query), true);
    assert.equal(validators['training-response'](result), true);
    assert.equal(
      validators['training-request']({ ...query, activities: [] }),
      false
    );
    assert.equal(
      validators['training-response']({ ...result, rawActivities: [] }),
      false
    );
  }
  const best = json('fixtures/training-best-response.json');
  assert.equal(
    validators['training-response']({ ...best, result: null }),
    true
  );
  assert.equal(
    validators['training-response']({ ...best, approximate: false }),
    false
  );
  assert.equal(
    validators['training-request']({
      kind: 'PERSONAL_BEST',
      distanceType: 'UNSUPPORTED',
    }),
    false
  );
  assert.equal(
    validators.error({
      requestId: 'synthetic-unavailable',
      code: 'TRAINING_DATA_UNAVAILABLE',
      message: '训练数据暂不可用。',
    }),
    true
  );
});

test('public v1 contracts allow bounded context and projected evidence', () => {
  const context = { city: '上海', runningAt: '2026-11-21T07:00' };
  const evidence = {
    knowledge: { status: 'READY', sources: [{ title: '合成训练书' }] },
    weather: { status: 'READY', city: '上海', temperatureC: 16 },
  };
  const chatRequest = json('fixtures/chat-request.json');
  const chatResponse = json('fixtures/chat-response.json');
  const trainingRequest = json('fixtures/training-summary-request.json');
  const trainingResponse = json('fixtures/training-summary-response.json');
  assert.equal(validators['chat-request']({ ...chatRequest, context }), true);
  assert.equal(
    validators['chat-response']({ ...chatResponse, evidence }),
    true
  );
  assert.equal(
    validators['training-request']({
      ...trainingRequest,
      adviceContext: { ...context, goal: '恢复跑' },
    }),
    true
  );
  assert.equal(
    validators['training-response']({
      ...trainingResponse,
      evidence,
      advice: '用轻松配速恢复。',
    }),
    true
  );
  assert.equal(
    validators['chat-request']({
      ...chatRequest,
      context: { city: '上海', latitude: 31.2 },
    }),
    false
  );
  assert.equal(
    validators['chat-response']({
      ...chatResponse,
      evidence: {
        ...evidence,
        knowledge: {
          status: 'READY',
          sources: [{ title: '合成训练书', excerpt: '这里是未投影的正文' }],
        },
      },
    }),
    false
  );
});

test('owner SSE turns accept optional millisecond timestamps', () => {
  const data = {
    id: '00000000-0000-0000-0000-000000000001',
    question: '问题',
    answer: '回答',
  };
  const validate = validators['stream-event'];
  assert.ok(validate({ event: 'done', data }));
  assert.ok(
    validate({ event: 'done', data: { ...data, askedAt: 1700000000000 } })
  );
  for (const askedAt of [null, 0, -1, 1.5, '123', 253402300800000]) {
    assert.equal(
      validate({ event: 'done', data: { ...data, askedAt } }),
      false
    );
  }
});

test('daily evidence allows missing measurements and rejects non-public data', () => {
  const day = {
    date: '2026-12-19',
    maxPrecipitationProbability: 0,
    minTemperatureC: 12,
  };
  const validate = (dailyForecasts) =>
    validators['chat-response']({
      ...json('fixtures/chat-response.json'),
      evidence: {
        knowledge: { status: 'NOT_REQUESTED', sources: [] },
        weather: { status: 'READY', dailyForecasts },
      },
    });
  assert.equal(validate([day, { date: '2026-12-20' }]), true);
  assert.equal(validate([{ ...day, maxPrecipitationProbability: 101 }]), false);
  assert.equal(validate([{ ...day, latitude: 1 }]), false);
  assert.equal(validate([day, day, day]), false);
});
