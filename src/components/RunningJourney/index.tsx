import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getActivityData } from '@core/hooks/useActivities';
import { useLocale } from '@core/hooks/useLocale';
import {
  runningJourney,
  runningJourneyPath,
  type JourneyScope,
} from '@core/runningJourney';
import { JourneyMap } from './JourneyMap';
import { journeyRegionName } from './regionNames';
import styles from './style.module.css';

const scopes = [
  { scope: 'china', title: 'journeyChina', href: runningJourneyPath },
  {
    scope: 'world',
    title: 'journeyWorld',
    href: `${runningJourneyPath}?scope=world`,
  },
] as const;

function JourneyView({ scope }: { scope: JourneyScope }) {
  const activities = getActivityData();
  const { locale, t } = useLocale();
  const [selected, setSelected] = useState<string | null>(null);
  const { rows, total } = useMemo(
    () => runningJourney(activities, scope),
    [activities, scope]
  );
  const visited = useMemo(
    () => new Set(rows.map((region) => region.id)),
    [rows]
  );

  function selectRegion(id: string) {
    setSelected((current) => (current === id ? null : id));
  }

  return (
    <div className={styles.layout}>
      <JourneyMap
        scope={scope}
        visited={visited}
        selected={selected}
        onSelect={selectRegion}
      />
      <aside className={styles.progress}>
        <p className={styles.count}>
          <strong>{rows.length}</strong>
          {total !== null && <span> / {total}</span>}
        </p>
        <p className={styles.unit}>
          {t(
            scope === 'china' ? 'journeyChinaProgress' : 'journeyWorldProgress'
          )}
        </p>
        <section
          className={styles.regions}
          aria-labelledby="journey-regions-heading"
        >
          <h2 id="journey-regions-heading">{t('journeyRegions')}</h2>
          {rows.length === 0 ? (
            <p className={styles.empty}>{t('journeyEmpty')}</p>
          ) : (
            <ul className={styles.regionList}>
              {rows.map(({ id, name, activityCount }) => (
                <li key={id}>
                  <button
                    type="button"
                    aria-pressed={selected === id}
                    onClick={() => selectRegion(id)}
                  >
                    <span>{journeyRegionName(locale, id, name)}</span>
                    <span className={styles.activityCount}>
                      {activityCount.toLocaleString(locale)} {t('runs')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}

export default function RunningJourneyPage() {
  const { t } = useLocale();
  const [params] = useSearchParams();
  const scope = params.get('scope') === 'world' ? 'world' : 'china';

  return (
    <main className={styles.journey}>
      <header className={styles.heading}>
        <h1>{t('journey')}</h1>
        <p>{t('journeySource')}</p>
      </header>
      <div className={styles.controls}>
        <nav className={styles.scope} aria-label={t('journeyScope')}>
          {scopes.map((item) => (
            <Link
              key={item.scope}
              to={item.href}
              aria-current={scope === item.scope ? 'page' : undefined}
            >
              {t(item.title)}
            </Link>
          ))}
        </nav>
        <ul className={styles.legend}>
          <li>
            <span className={styles.visitedSwatch} aria-hidden="true" />
            {t('journeyVisited')}
          </li>
          <li>
            <span className={styles.unvisitedSwatch} aria-hidden="true" />
            {t('journeyUnvisited')}
          </li>
        </ul>
      </div>
      <JourneyView key={scope} scope={scope} />
    </main>
  );
}
