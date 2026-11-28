import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { formatDistanceMeters } from '@core/activityDisplay';
import { getActivityData } from '@core/hooks/useActivities';
import { useLocale } from '@core/hooks/useLocale';
import {
  runningJourney,
  runningJourneyPath,
  sortJourneyRegions,
  type JourneyScope,
  type JourneySortDirection,
  type JourneySortMetric,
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

const metricColumns = [
  { metric: 'activityCount', label: 'journeyCountColumn' },
  { metric: 'distanceM', label: 'journeyDistanceColumn' },
] as const;

function JourneyView({ scope }: { scope: JourneyScope }) {
  const activities = getActivityData();
  const { locale, t } = useLocale();
  const [selected, setSelected] = useState<string | null>(null);
  const [sort, setSort] = useState<{
    metric: JourneySortMetric;
    direction: JourneySortDirection;
  }>({ metric: 'distanceM', direction: 'descending' });
  const scrollRef = useRef<HTMLDivElement>(null);
  const { rows, total } = useMemo(
    () => runningJourney(activities, scope),
    [activities, scope]
  );
  const visited = useMemo(
    () => new Set(rows.map((region) => region.id)),
    [rows]
  );
  const sortedRows = useMemo(
    () => sortJourneyRegions(rows, sort.metric, sort.direction),
    [rows, sort]
  );

  function selectRegion(id: string) {
    setSelected((current) => (current === id ? null : id));
  }

  function sortBy(metric: JourneySortMetric) {
    setSort((current) => ({
      metric,
      direction:
        current.metric === metric && current.direction === 'descending'
          ? 'ascending'
          : 'descending',
    }));
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }

  function locateRegion(id: string) {
    setSelected(id);
    const scroll = scrollRef.current;
    const row = scroll?.querySelector<HTMLTableRowElement>(
      `[data-region-id="${CSS.escape(id)}"]`
    );
    if (!scroll || !row) return;

    const listBounds = scroll.getBoundingClientRect();
    const rowBounds = row.getBoundingClientRect();
    const headerHeight =
      row.closest('table')?.tHead?.getBoundingClientRect().height ?? 0;
    const above = rowBounds.top - listBounds.top - headerHeight;
    const below = rowBounds.bottom - listBounds.bottom;
    scroll.scrollTop += above < 0 ? above : Math.max(0, below);

    // A stacked list may itself be below the viewport after the row is revealed.
    const visibleRow = row.getBoundingClientRect();
    if (visibleRow.top < 0 || visibleRow.bottom > window.innerHeight)
      row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  return (
    <div className={styles.layout}>
      <JourneyMap
        scope={scope}
        visited={visited}
        selected={selected}
        onSelect={locateRegion}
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
            <div ref={scrollRef} className={styles.tableScroll}>
              <table
                className={styles.regionTable}
                aria-labelledby="journey-regions-heading"
              >
                <thead>
                  <tr>
                    <th scope="col">{t('journeyRegionColumn')}</th>
                    {metricColumns.map(({ metric, label }) => {
                      const direction =
                        metric === sort.metric ? sort.direction : undefined;
                      return (
                        <th
                          key={metric}
                          scope="col"
                          className={styles[metric]}
                          aria-sort={direction}
                        >
                          <button type="button" onClick={() => sortBy(metric)}>
                            {t(label)}
                            <span aria-hidden="true">
                              {direction === 'ascending'
                                ? '↑'
                                : direction === 'descending'
                                  ? '↓'
                                  : '↕'}
                            </span>
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.map(({ id, name, activityCount, distanceM }) => (
                    <tr
                      key={id}
                      className={styles.regionRow}
                      data-region-id={id}
                    >
                      <th scope="row">
                        <button
                          type="button"
                          aria-pressed={selected === id}
                          onClick={() => selectRegion(id)}
                        >
                          {journeyRegionName(locale, id, name)}
                        </button>
                      </th>
                      <td>{activityCount.toLocaleString(locale)}</td>
                      <td>{formatDistanceMeters(distanceM)} km</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
