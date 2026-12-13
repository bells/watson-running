const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function isQuestionTime(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 253402300799999
  );
}

function beijingParts(timestamp: number) {
  const { year, month, day, hour, minute } = Object.fromEntries(
    clock.formatToParts(timestamp).map(({ type, value }) => [type, value])
  );
  return {
    year,
    month,
    day,
    date: `${year}-${month}-${day}`,
    time: `${hour}:${minute}`,
  };
}

export function questionTime(askedAt?: number, now?: number) {
  if (!isQuestionTime(askedAt)) return '';
  const { year, month, day, date, time } = beijingParts(askedAt);
  if (now === undefined) return `${date} ${time}`;
  const today = beijingParts(now);
  if (today.date === date) return '今天 ' + time;
  if (beijingParts(now - 86400000).date === date) return '昨天 ' + time;
  const prefix = today.year === year ? '' : year + '年';
  return `${prefix}${Number(month)}月${Number(day)}日 ${time}`;
}
