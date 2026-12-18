import type {
  DailyForecast,
  RunningEvidence,
} from './services/runAgentEvidence';

interface EvidenceSection {
  title: string;
  summary?: string;
  items?: string[];
  metrics?: [string, string][];
  source?: { name: string; url: string };
}

function dailySummary(day: DailyForecast) {
  const values: string[] = [];
  if (day.minTemperatureC !== undefined)
    values.push(`最低 ${day.minTemperatureC} °C`);
  if (day.maxTemperatureC !== undefined)
    values.push(`最高 ${day.maxTemperatureC} °C`);
  if (day.maxPrecipitationProbability !== undefined)
    values.push(`最高降水概率 ${day.maxPrecipitationProbability}%`);
  if (day.maxWindKph !== undefined)
    values.push(`最大风速 ${day.maxWindKph} km/h`);
  return `${day.date} · ${values.join('，') || '暂无预报'}`;
}

export function evidenceSections(
  evidence?: RunningEvidence
): EvidenceSection[] {
  const { knowledge, weather } = evidence ?? {};
  const sections: EvidenceSection[] = [];
  if (knowledge && knowledge.status !== 'NOT_REQUESTED') {
    const title = '书籍来源';
    if (knowledge.status === 'READY' && knowledge.sources.length) {
      sections.push({
        title,
        items: knowledge.sources.map(
          ({ title, chapter }) =>
            `《${title}》${chapter ? ' · ' + chapter : ''}`
        ),
      });
    } else {
      sections.push({
        title,
        summary:
          knowledge.status === 'NO_MATCH'
            ? '书库暂无匹配依据。'
            : '暂时无法取得书籍依据。',
      });
    }
  }
  if (!weather || weather.status === 'NOT_REQUESTED') return sections;
  const title = '天气依据';
  if (weather.status !== 'READY') {
    sections.push({
      title,
      summary:
        weather.status === 'NO_MATCH'
          ? '没有对应地点或时段的天气。'
          : '天气暂不可用。',
    });
    return sections;
  }
  const metrics: [string, string][] = [];
  for (const [label, value, unit] of [
    ['气温', weather.temperatureC, ' °C'],
    ['体感', weather.apparentTemperatureC, ' °C'],
    ['降水概率', weather.precipitationProbability, '%'],
    ['风速', weather.windKph, ' km/h'],
    ['欧洲空气质量指数', weather.europeanAqi, ''],
  ] as const) {
    if (value !== undefined) metrics.push([label, `${value}${unit}`]);
  }
  sections.push({
    title,
    summary: [
      weather.city,
      weather.validAt?.replace('T', ' '),
      weather.timezone,
    ]
      .filter(Boolean)
      .join(' · '),
    items: weather.dailyForecasts?.map(dailySummary),
    metrics,
    source: { name: 'Open-Meteo', url: 'https://open-meteo.com/' },
  });
  return sections;
}
