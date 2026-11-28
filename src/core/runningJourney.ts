import { aggregateActivityRegions } from './activityGeography';
import { chinaProvinceCount } from './regionCatalog';
import type { Activity } from './types';

export type JourneyScope = 'china' | 'world';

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
