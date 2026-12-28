import { formatPace, type ActivityDetail } from '@core/activityDetail';
import type { RunReviewReport } from '@core/services/runAgentReview';
import { anomalyContext, reviewMeasurements } from './measurements';
import styles from './style.module.css';

export function Performance({
  report,
  detail,
}: {
  report: RunReviewReport;
  detail: ActivityDetail | null;
}) {
  const pacing = report.pacing;
  const matching =
    detail &&
    detail.run_id === report.runId &&
    detail.moving_seconds === report.facts.movingSeconds &&
    Math.abs(detail.distance_m - report.facts.distanceMeters) < 0.01 &&
    pacing?.sections.every(
      (s) =>
        detail.splits[s.toKm - 1]?.cumulative_moving_seconds === s.endSecond &&
        (s.fromKm === 1 ||
          detail.splits[s.fromKm - 2]?.cumulative_moving_seconds ===
            s.startSecond)
    )
      ? detail
      : null;
  const { rows, finding } = reviewMeasurements(
    matching,
    pacing?.sections ?? []
  );
  const context = pacing?.suspectKm
    ? anomalyContext(matching, pacing.suspectKm)
    : null;
  const heart = rows.some((row) => row.heart !== null);
  const cadence = rows.some((row) => row.cadence !== null);
  const stride = rows.some((row) => row.stride !== null);
  return (
    <section className={styles.performance}>
      <h3>本次表现</h3>
      {report.observations.map((text) => (
        <p key={text}>{text}</p>
      ))}
      {pacing && (
        <>
          <table className={styles.sections} aria-label="整公里分段对照">
            <thead>
              <tr>
                <th>
                  区间<small>公里</small>
                </th>
                <th>
                  均配<small>分/公里</small>
                </th>
                {heart && (
                  <th>
                    心率<small>次/分</small>
                  </th>
                )}
                {cadence && (
                  <th>
                    步频<small>步/分</small>
                  </th>
                )}
                {stride && (
                  <th>
                    估算步幅<small>米</small>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.fromKm}>
                  <th scope="row">
                    {row.fromKm === row.toKm
                      ? row.fromKm
                      : `${row.fromKm}–${row.toKm}`}
                  </th>
                  <td>{formatPace(row.paceSecondsPerKm, 1000)}</td>
                  {heart && <td>{row.heart?.toFixed(0) ?? '—'}</td>}
                  {cadence && <td>{row.cadence?.toFixed(0) ?? '—'}</td>}
                  {stride && <td>{row.stride?.toFixed(2) ?? '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <p className={styles.note}>
            按设备记录的整公里分组，尾段不参与比较。
            {(heart || cadence || stride) && '采样覆盖不足的指标以「—」显示。'}
          </p>
          {finding && <p>{finding}</p>}
          {pacing.suspectKm && (
            <aside className={styles.caution}>
              <h4>第 {pacing.suspectKm} 公里 · 计距存疑</h4>
              <p>{pacing.caution}</p>
              {context && <p>{context}</p>}
            </aside>
          )}
        </>
      )}
    </section>
  );
}
