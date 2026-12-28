export interface RunningAdviceContext {
  city?: string;
  runningAt?: string;
  goal?: string;
}

export function runningAdviceContext(
  city: string,
  runningAt: string,
  goal = ''
): RunningAdviceContext | undefined {
  const location = city.trim();
  const trainingGoal = goal.trim();
  if (!location && !trainingGoal) return undefined;
  return {
    ...(location && { city: location }),
    ...(location && runningAt && { runningAt }),
    ...(trainingGoal && { goal: trainingGoal }),
  };
}

type EvidenceStatus = 'READY' | 'NOT_REQUESTED' | 'UNAVAILABLE' | 'NO_MATCH';

export interface KnowledgeEvidence {
  status: EvidenceStatus;
  sources: { title: string; chapter?: string }[];
}

export interface DailyForecast {
  date: string;
  minTemperatureC?: number;
  maxTemperatureC?: number;
  maxPrecipitationProbability?: number;
  maxWindKph?: number;
}

export interface WeatherEvidence {
  dailyForecasts?: DailyForecast[];
  status: EvidenceStatus;
  city?: string;
  timezone?: string;
  validAt?: string;
  observedAt?: string;
  temperatureC?: number;
  apparentTemperatureC?: number;
  precipitationProbability?: number;
  windKph?: number;
  europeanAqi?: number;
}

export interface RunningEvidence {
  knowledge?: KnowledgeEvidence;
  weather?: WeatherEvidence;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEvidenceStatus(value: unknown): value is EvidenceStatus {
  return (
    value === 'READY' ||
    value === 'NOT_REQUESTED' ||
    value === 'UNAVAILABLE' ||
    value === 'NO_MATCH'
  );
}

export function readKnowledgeEvidence(
  value: unknown
): KnowledgeEvidence | undefined {
  if (!isObject(value) || !isEvidenceStatus(value.status)) return undefined;
  const sources = new Map<string, KnowledgeEvidence['sources'][number]>();
  const rawSources: unknown[] = Array.isArray(value.sources)
    ? value.sources
    : [];
  for (const source of rawSources) {
    if (!isObject(source) || typeof source.title !== 'string') continue;
    const title = source.title.trim();
    if (!title) continue;
    const chapter =
      typeof source.chapter === 'string' ? source.chapter.trim() : '';
    sources.set(JSON.stringify([title, chapter]), {
      title,
      ...(chapter && { chapter }),
    });
  }
  return { status: value.status, sources: Array.from(sources.values()) };
}

const weatherTextFields = [
  'city',
  'timezone',
  'validAt',
  'observedAt',
] as const;
const weatherNumericFields = [
  'temperatureC',
  'apparentTemperatureC',
  'precipitationProbability',
  'windKph',
  'europeanAqi',
] as const;

function readDailyForecasts(value: unknown): DailyForecast[] | undefined {
  if (!Array.isArray(value) || value.length < 1 || value.length > 2) return;
  const days: DailyForecast[] = [];
  for (const row of value) {
    if (
      !isObject(row) ||
      typeof row.date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
      !Number.isFinite(Date.parse(row.date)) ||
      new Date(row.date).toISOString().slice(0, 10) !== row.date ||
      (days.length && days[0].date >= row.date)
    )
      return;
    const day: DailyForecast = { date: row.date };
    for (const key of [
      'minTemperatureC',
      'maxTemperatureC',
      'maxPrecipitationProbability',
      'maxWindKph',
    ] as const) {
      const n = row[key];
      if (typeof n !== 'number' || !Number.isFinite(n)) continue;
      if (
        key === 'maxPrecipitationProbability' &&
        (!Number.isInteger(n) || n < 0 || n > 100)
      )
        continue;
      if (key === 'maxWindKph' && n < 0) continue;
      day[key] = n;
    }
    days.push(day);
  }
  return days;
}

export function readWeatherEvidence(
  value: unknown
): WeatherEvidence | undefined {
  if (!isObject(value) || !isEvidenceStatus(value.status)) return undefined;
  const weather: WeatherEvidence = { status: value.status };
  for (const key of weatherTextFields) {
    const entry = value[key];
    if (typeof entry === 'string' && entry.trim()) weather[key] = entry;
  }
  for (const key of weatherNumericFields) {
    const entry = value[key];
    if (typeof entry === 'number' && Number.isFinite(entry))
      weather[key] = entry;
  }
  if (weather.status === 'READY') {
    const days = readDailyForecasts(value.dailyForecasts);
    if (days) weather.dailyForecasts = days;
  }
  return weather;
}

export function readRunningEvidence(
  value: unknown
): RunningEvidence | undefined {
  if (!isObject(value)) return undefined;
  // 两类依据独立校验。旧会话缺失天气字段时仍应能回看已有书籍来源。
  const knowledge = readKnowledgeEvidence(value.knowledge);
  const weather = readWeatherEvidence(value.weather);
  if (!knowledge && !weather) return undefined;
  return { ...(knowledge && { knowledge }), ...(weather && { weather }) };
}
