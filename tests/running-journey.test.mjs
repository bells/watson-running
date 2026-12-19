import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { tsModule } from './ts-loader.mjs';

const { runningJourney, sortJourneyRegions } = await import(
  tsModule(new URL('../src/core/runningJourney.ts', import.meta.url))
);

const run = (location_country, overrides = {}) => ({
  location_country,
  type: 'Run',
  distance: 5000,
  ...overrides,
});

test('China counts each province once and includes only public runs with a province', () => {
  const progress = runningJourney(
    [
      run('深圳:广东'),
      run('广州:广东省'),
      run('北京'),
      run('上海', { type: 'Ride' }),
      run('日本'),
      run(null),
    ],
    'china'
  );
  assert.equal(progress.total, 34);
  assert.deepEqual(
    progress.rows.map(({ id, activityCount }) => [id, activityCount]),
    [
      ['CHN:province:440000', 2],
      ['CHN:province:110000', 1],
    ]
  );
});

test('World merges provinces into a country and counts distinct provider countries', () => {
  const progress = runningJourney(
    [run('深圳:广东'), run('北京'), run('日本'), run('未知地点')],
    'world'
  );
  assert.equal(progress.total, null);
  assert.deepEqual(
    progress.rows.map(({ id, activityCount }) => [id, activityCount]),
    [
      ['country:CHN', 2],
      ['country:JPN', 1],
    ]
  );
});

test('Journey does not unlock an additional province found only in route geography', () => {
  const [crossProvinceRun] = JSON.parse(
    readFileSync(
      new URL('./fixtures/geography-activities.json', import.meta.url)
    )
  );
  const progress = runningJourney([crossProvinceRun], 'china');
  assert.deepEqual(
    progress.rows.map(({ id }) => id),
    ['CHN:province:440000']
  );
});

test('sorting by run count or distance uses the requested direction without changing the source rows', () => {
  const { rows } = runningJourney(
    [
      run('广东', { distance: 3000 }),
      run('广东', { distance: 2000 }),
      run('北京', { distance: 12000 }),
      run('江西', { distance: 3000 }),
    ],
    'china'
  );
  const regionCodes = (entries) => entries.map(({ id }) => id.slice(-6));

  assert.deepEqual(
    regionCodes(sortJourneyRegions(rows, 'activityCount', 'descending')),
    ['440000', '110000', '360000']
  );
  assert.deepEqual(
    regionCodes(sortJourneyRegions(rows, 'activityCount', 'ascending')),
    ['110000', '360000', '440000']
  );
  assert.deepEqual(
    regionCodes(sortJourneyRegions(rows, 'distanceM', 'ascending')),
    ['360000', '440000', '110000']
  );
  assert.deepEqual(
    regionCodes(sortJourneyRegions(rows, 'distanceM', 'descending')),
    ['110000', '440000', '360000']
  );
  assert.deepEqual(regionCodes(rows), ['110000', '440000', '360000']);
});

test('the GitHub Pages fallback retains world scope and fragment under either base', () => {
  const fallback = readFileSync(
    new URL('../public/404.html', import.meta.url),
    'utf8'
  );
  const script = fallback.match(/<script\s*>([\s\S]*?)<\/script\s*>/i)?.[1];
  assert.ok(script);

  for (const base of ['/', '/watson-running/']) {
    const origin = 'https://running.example';
    const destination = `${base}journey?scope=world#map`;
    const location = new URL(destination, origin);
    const storage = new Map();
    let redirectedTo;
    location.replace = (url) => {
      redirectedTo = url;
    };
    runInNewContext(script, {
      window: { location },
      sessionStorage: { setItem: (key, value) => storage.set(key, value) },
    });
    assert.equal(storage.get('redirect'), destination);
    assert.equal(redirectedTo, origin + base);
  }
});
