import { evidenceSections } from '@core/runningEvidenceDisplay';
import { useId } from 'react';
import type { RunningEvidence } from '@core/services/runAgentEvidence';
import type { DeviceCityControl } from './useDeviceCity';
import styles from './style.module.css';

const deviceLocationMessages: Partial<
  Record<DeviceCityControl['status'], string>
> = {
  'permission-denied':
    '定位权限未开启，请在浏览器的网站设置中允许定位，或手动填写城市。',
  'position-unavailable':
    '浏览器暂时无法取得设备位置，请检查系统定位设置或手动填写城市。',
  'position-timeout': '获取设备位置超时，可重试或手动填写城市。',
  'position-coarse': '设备定位精度不足，可手动填写城市。',
  'city-unavailable': '已取得设备位置，但城市查询失败。可重试或手动填写。',
};

export interface RunningLocation {
  city: string;
  runningAt: string;
}

export const emptyRunningLocation: RunningLocation = {
  city: '',
  runningAt: '',
};

export function RunningLocationFields({
  location,
  onChange,
  disabled,
  deviceCity,
}: {
  location: RunningLocation;
  onChange: (_location: RunningLocation) => void;
  disabled?: boolean;
  deviceCity?: DeviceCityControl;
}) {
  const devicePrivacyId = useId();
  return (
    <div className={styles.location}>
      <label>
        出跑城市
        <input
          type="text"
          autoComplete="off"
          placeholder="例如上海"
          maxLength={80}
          value={location.city}
          disabled={disabled}
          onChange={(event) =>
            onChange({ ...location, city: event.target.value })
          }
        />
      </label>
      <label>
        当地开跑时间（选填）
        <input
          type="datetime-local"
          value={location.runningAt}
          disabled={disabled || !location.city.trim()}
          onChange={(event) =>
            onChange({ ...location, runningAt: event.target.value })
          }
        />
      </label>
      {deviceCity && (
        <div className={styles.deviceLocation}>
          <button
            type="button"
            className={styles.locate}
            onClick={deviceCity.locate}
            disabled={disabled || deviceCity.status === 'pending'}
            aria-describedby={devicePrivacyId}
          >
            {deviceCity.status === 'pending' ? '正在定位…' : '使用设备定位'}
          </button>
          <small id={devicePrivacyId}>
            已授权时，打开助手会向 BigDataCloud 发送公里级坐标查询城市。
          </small>
          <p role="status">{deviceLocationMessages[deviceCity.status]}</p>
        </div>
      )}
    </div>
  );
}

export function RunningEvidenceDetails({
  evidence,
}: {
  evidence?: RunningEvidence;
}) {
  const sections = evidenceSections(evidence);
  if (!sections.length) return null;
  return (
    <aside className={styles.evidence} aria-label="回答依据">
      {sections.map(({ title, summary, items, metrics, source }) => (
        <div key={title}>
          <strong>{title}</strong>
          {summary && <p>{summary}</p>}
          {items && (
            <ul>
              {items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
          {!!metrics?.length && (
            <dl className={styles.metrics}>
              {metrics.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {source && (
            <p>
              天气数据来自{' '}
              <a href={source.url} target="_blank" rel="noreferrer">
                {source.name}
              </a>
            </p>
          )}
        </div>
      ))}
    </aside>
  );
}
