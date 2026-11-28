import { regionCatalog } from '@core/regionCatalog';
import type { Locale } from '@core/i18n';

const provinceNames: Record<string, string> = {
  '11': 'Beijing',
  '12': 'Tianjin',
  '13': 'Hebei',
  '14': 'Shanxi',
  '15': 'Inner Mongolia',
  '21': 'Liaoning',
  '22': 'Jilin',
  '23': 'Heilongjiang',
  '31': 'Shanghai',
  '32': 'Jiangsu',
  '33': 'Zhejiang',
  '34': 'Anhui',
  '35': 'Fujian',
  '36': 'Jiangxi',
  '37': 'Shandong',
  '41': 'Henan',
  '42': 'Hubei',
  '43': 'Hunan',
  '44': 'Guangdong',
  '45': 'Guangxi',
  '46': 'Hainan',
  '50': 'Chongqing',
  '51': 'Sichuan',
  '52': 'Guizhou',
  '53': 'Yunnan',
  '54': 'Tibet',
  '61': 'Shaanxi',
  '62': 'Gansu',
  '63': 'Qinghai',
  '64': 'Ningxia',
  '65': 'Xinjiang',
  '71': 'Taiwan',
  '81': 'Hong Kong',
  '82': 'Macao',
};

const regions = new Map(
  regionCatalog.regions.map((region) => [region.id, region])
);
const enCountryNames = new Intl.DisplayNames('en', {
  type: 'region',
  fallback: 'none',
});

export function journeyRegionName(
  locale: Locale,
  id: string | null,
  fallback: string,
  countryCode?: string
) {
  if (locale === 'zh') return fallback;
  const entry = id ? regions.get(id) : undefined;
  if (entry?.level === 'province')
    return provinceNames[entry.code.slice(0, 2)] ?? fallback;
  if (countryCode && /^[A-Z]{2}$/.test(countryCode))
    return enCountryNames.of(countryCode) ?? fallback;
  return entry?.aliases.find((alias) => /^[A-Za-z]/.test(alias)) ?? fallback;
}
