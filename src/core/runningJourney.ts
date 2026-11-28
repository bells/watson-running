import { aggregateActivityRegions } from './activityGeography';
import { chinaProvinceCount } from './regionCatalog';
import type { Activity } from './types';

export type JourneyScope = 'china' | 'world';
export type JourneySortMetric = 'activityCount' | 'distanceM';
export type JourneySortDirection = 'ascending' | 'descending';

export const runningJourneyPath = '/journey';

export function runningJourney(
  activities: readonly Pick<
    Activity,
    'type' | 'distance' | 'location_country' | 'geography'
  >[],
  scope: JourneyScope
) {
  const { rows } = aggregateActivityRegions(
    activities,
    'provider',
    scope === 'china' ? 'province' : 'country',
    { sport: 'Run' }
  );

  return { rows, total: scope === 'china' ? chinaProvinceCount : null };
}

type JourneyRegion = ReturnType<typeof runningJourney>['rows'][number];

export function sortJourneyRegions(
  rows: readonly JourneyRegion[],
  metric: JourneySortMetric,
  direction: JourneySortDirection
) {
  const sign = direction === 'ascending' ? 1 : -1;
  return [...rows].sort(
    (a, b) => sign * (a[metric] - b[metric]) || a.id.localeCompare(b.id)
  );
}
