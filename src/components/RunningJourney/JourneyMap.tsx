import { useEffect, useState } from 'react';
import type {
  FeatureCollection,
  MultiPolygon,
  Polygon,
  Position,
} from 'geojson';
import { useLocale } from '@core/hooks/useLocale';
import type { JourneyScope } from '@core/runningJourney';
import chinaUrl from '@/assets/china-provinces.json?url';
import worldUrl from '@/static/world.zh.json?url';
import styles from './style.module.css';
import { journeyRegionName } from './regionNames';

type BoundaryProperties = {
  name: string;
  adcode?: number | string;
  iso_a2?: string;
  iso_a3?: string;
};

type BoundaryCollection = FeatureCollection<
  Polygon | MultiPolygon,
  BoundaryProperties
>;

type BoundaryPath = {
  key: string;
  id: string | null;
  name: string;
  countryCode?: string;
  path: string;
};

const maps = {
  china: {
    url: chinaUrl,
    width: 720,
    height: 690,
    minLng: 72,
    maxLng: 137,
    minLat: 2,
    maxLat: 55,
  },
  world: {
    url: worldUrl,
    width: 1000,
    height: 490,
    minLng: -180,
    maxLng: 180,
    minLat: -90,
    maxLat: 90,
  },
};

function boundaryPaths(collection: BoundaryCollection, scope: JourneyScope) {
  const { width, height, minLng, maxLng, minLat, maxLat } = maps[scope];
  function ringPath(ring: Position[]) {
    return (
      ring
        .map(([longitude, latitude], index) => {
          const x = ((longitude - minLng) / (maxLng - minLng)) * width;
          const y = ((maxLat - latitude) / (maxLat - minLat)) * height;
          return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ') + 'Z'
    );
  }

  return collection.features.map(({ properties, geometry }): BoundaryPath => {
    const code = String(properties.adcode ?? properties.iso_a3 ?? '');
    const id =
      scope === 'china'
        ? /^\d{6}$/.test(code)
          ? `CHN:province:${code}`
          : null
        : /^[A-Z]{3}$/.test(code)
          ? `country:${code}`
          : null;
    const polygons =
      geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.coordinates;
    return {
      key: `${code}:${properties.name}`,
      id,
      name: properties.name,
      countryCode: properties.iso_a2,
      path: polygons.flatMap((polygon) => polygon.map(ringPath)).join(' '),
    };
  });
}

export function JourneyMap({
  scope,
  visited,
  selected,
  onSelect,
}: {
  scope: JourneyScope;
  visited: ReadonlySet<string>;
  selected: string | null;
  onSelect: (_id: string) => void;
}) {
  const { locale, t } = useLocale();
  const [paths, setPaths] = useState<BoundaryPath[] | null>(null);
  const [failed, setFailed] = useState(false);
  const { url, width, height } = maps[scope];

  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok)
          throw new Error(`Map boundary asset: ${response.status}`);
        return response.json() as Promise<BoundaryCollection>;
      })
      .then((collection) => {
        if (!collection.features.length)
          throw new Error('Empty map boundary asset');
        if (!controller.signal.aborted)
          setPaths(boundaryPaths(collection, scope));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [scope, url]);

  return (
    <figure
      className={`${styles.map} ${styles[scope]}`}
      aria-label={t(scope === 'china' ? 'journeyChina' : 'journeyWorld')}
    >
      {paths ? (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          aria-hidden="true"
          fillRule="evenodd"
        >
          {paths.map(({ key, id, name, countryCode, path }) => {
            const hasRun = id !== null && visited.has(id);
            return (
              <path
                key={key}
                d={path}
                className={styles.boundary}
                data-visited={hasRun}
                data-selected={id !== null && selected === id}
                onClick={hasRun ? () => onSelect(id) : undefined}
              >
                {name && (
                  <title>
                    {journeyRegionName(locale, id, name, countryCode)}
                  </title>
                )}
              </path>
            );
          })}
        </svg>
      ) : (
        <p role="status">
          {t(failed ? 'journeyMapError' : 'journeyMapLoading')}
        </p>
      )}
    </figure>
  );
}
