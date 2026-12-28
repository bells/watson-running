import type { ActivityDetail } from '@core/activityDetail';
import type { ReviewSection } from '@core/services/runAgentReview';

type Metric = 'heart_rate_bpm' | 'cadence_spm' | 'stride_m_estimate';

export function sectionMeasurements(
  detail: ActivityDetail | null,
  start: number,
  end: number
) {
  const interval = detail?.sample_interval_seconds ?? 0;
  const samples =
    detail?.samples.filter(
      (s) => s.moving_seconds >= start && s.moving_seconds < end
    ) ?? [];
  // Missing or duplicated time slots cannot stand in for a whole section.
  function mean(key: Metric, low: number, high: number): number | null {
    if (interval <= 0 || end <= start) return null;
    const slots = new Map<number, number>();
    for (const sample of samples) {
      const value = sample[key];
      if (value !== null && value >= low && value <= high)
        slots.set(Math.floor(sample.moving_seconds / interval), value);
    }
    if (slots.size < 3 || slots.size * interval < (end - start) * 0.75)
      return null;
    return [...slots.values()].reduce((sum, v) => sum + v, 0) / slots.size;
  }
  return {
    heart: mean('heart_rate_bpm', 35, 230),
    cadence: mean('cadence_spm', 60, 240),
    stride: mean('stride_m_estimate', 0.2, 2.5),
  };
}

export function reviewMeasurements(
  detail: ActivityDetail | null,
  sections: ReviewSection[]
) {
  const rows = sections.map((section) => ({
    ...section,
    ...sectionMeasurements(detail, section.startSecond, section.endSecond),
  }));
  const a = rows.at(-2),
    b = rows.at(-1);
  let finding = '';
  if (
    a &&
    b &&
    a.cadence !== null &&
    b.cadence !== null &&
    a.stride !== null &&
    b.stride !== null &&
    a.toKm > a.fromKm &&
    b.toKm > b.fromKm &&
    Math.abs(a.cadence - b.cadence) <= 3 &&
    Math.abs(a.stride - b.stride) >= 0.05 &&
    (a.stride - b.stride) * (b.paceSecondsPerKm - a.paceSecondsPerKm) > 0
  ) {
    finding = `最后两段的平均步频从 ${Math.round(a.cadence)} 到 ${Math.round(b.cadence)} 步/分，变化很小。估算步幅从 ${a.stride.toFixed(2)} 米${a.stride > b.stride ? '缩短' : '增加'}到 ${b.stride.toFixed(2)} 米。`;
    if (a.heart !== null && b.heart !== null)
      finding += `同期平均心率从 ${Math.round(a.heart)} 到 ${Math.round(b.heart)} 次/分。`;
    finding +=
      a.stride > b.stride
        ? '可以回想放慢时的坡度和体感。步幅缩短的原因还不能确定，不必刻意跨大步去追回配速。'
        : '可以回想提速时的坡度和体感，看看步幅增加时动作是否仍然放松。';
  }
  return { rows, finding };
}

export function anomalyContext(detail: ActivityDetail | null, km: number) {
  if (!detail) return '';
  const group = detail.splits.slice(km - 2, km + 1);
  if (
    group.length !== 3 ||
    group.some((s) => s.partial || Math.abs(s.distance_m - 1000) > 5)
  )
    return '';
  const values = group.map(
    (s) =>
      sectionMeasurements(
        detail,
        s.cumulative_moving_seconds - s.moving_seconds,
        s.cumulative_moving_seconds
      ).cadence
  );
  if (
    !values.every((v): v is number => v !== null) ||
    Math.max(...values) - Math.min(...values) > 5
  )
    return '';
  const middle = group[1];
  const end = middle.cumulative_moving_seconds;
  const start = end - middle.moving_seconds;
  const stride = sectionMeasurements(detail, start, end).stride;
  const samples = detail.samples.filter(
    (s) => s.moving_seconds >= start && s.moving_seconds < end
  );
  const complete =
    Math.abs(
      samples.length * detail.sample_interval_seconds - middle.moving_seconds
    ) < detail.sample_interval_seconds &&
    samples.every(
      (s, i) =>
        s.steps !== null &&
        s.steps > 0 &&
        (i === 0 ||
          s.moving_seconds - samples[i - 1].moving_seconds ===
            detail.sample_interval_seconds)
    );
  const steps = samples.reduce((sum, s) => sum + (s.steps ?? 0), 0);
  if (
    complete &&
    stride !== null &&
    steps > 0 &&
    middle.distance_m / steps > 1.5 * stride
  ) {
    return `这段时间约记录了 ${steps} 步。按表上距离算，每步要跨 ${(middle.distance_m / steps).toFixed(2)} 米，而同期估算步幅约为 ${stride.toFixed(2)} 米。相邻三公里的步频也很接近（${values.map((v) => Math.round(v)).join('、')} 步/分）。`;
  }
  return `第 ${km - 1}、${km}、${km + 1} 公里的平均步频分别为 ${values.map((v) => Math.round(v)).join('、')} 步/分，步频没有随配速读数一起突增。`;
}
