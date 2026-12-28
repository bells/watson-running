import type { ActivitySplit } from './activityDetail';

// JoyRun inserts a timing mat inside a kilometre. Only join known race
// checkpoints, preserving the original time and distance at the next marker.
export function kilometreSplits(source: ActivitySplit[]): ActivitySplit[] {
  const result: ActivitySplit[] = [];
  for (let i = 0; i < source.length; i++) {
    const split = source[i];
    const at = split.cumulative_distance_m;
    const remainder = at % 1000;
    if (
      split.partial ||
      ![21097, 21098, 42195].includes(at) ||
      split.distance_m !== remainder ||
      result.at(-1)?.cumulative_distance_m !== at - remainder
    ) {
      result.push(split);
      continue;
    }
    const next = source[i + 1];
    if (!next) {
      result.push({ ...split, partial: true });
      continue;
    }
    const meters = remainder + next.distance_m;
    if (
      (next.partial
        ? i + 2 !== source.length || meters >= 1000
        : meters !== 1000) ||
      next.cumulative_distance_m !== at + next.distance_m ||
      next.cumulative_moving_seconds !==
        split.cumulative_moving_seconds + next.moving_seconds
    ) {
      result.push(split);
      continue;
    }
    result.push({
      ...next,
      distance_m: meters,
      moving_seconds: split.moving_seconds + next.moving_seconds,
    });
    i++;
  }
  return result;
}
