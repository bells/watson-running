export const siteOrigin = 'https://run.watsonzhu.cn';

const home = {
  path: '',
  heading: 'Watson 的跑步记录',
  title: 'Watson Running | 个人跑步记录、跑量与轨迹地图',
  description:
    '查看 Watson 的公开长跑日志，按年份和运动类型浏览跑步距离、配速、运动时长和轨迹地图。',
};
const summary = {
  path: 'summary',
  heading: '历年跑量与运动统计',
  title: '历年跑量与运动统计 | Watson Running',
  description:
    '按年、月、周或日查看 Watson 的跑步次数、累计距离、运动时长与平均配速，比较不同时期的训练量。',
};
const journey = {
  path: 'journey',
  heading: '跑步之旅',
  title: '跑步之旅 | Watson 跑过的中国省份与世界各国',
  description:
    '从中国各省级行政区到世界各国，查看 Watson 在各地的跑步次数和里程。地区按运动平台标注的地点统计。',
};

export function publicPages(classic: boolean) {
  return classic ? [home, summary, journey] : [home, journey];
}

export function searchMetadata(
  pathname: string,
  base: string,
  classic: boolean
) {
  const path = pathname.replace(/^\/|\/$/g, '');
  const page = publicPages(classic).find((item) => item.path === path);
  if (!page) {
    const meta: Record<string, string> = { robots: 'noindex, follow' };
    return {
      title:
        path === 'activity' || path.startsWith('activity/')
          ? '运动详情 | Watson Running'
          : 'Watson Running',
      meta,
      canonical: null,
      graph: null,
    };
  }
  const root = new URL(base, siteOrigin).href;
  const canonical = root + page.path;
  const { title, description } = page;
  const image = root + 'images/logo.png';
  const meta: Record<string, string> = {
    description,
    robots: 'index, follow, max-image-preview:large',
    'og:type': 'website',
    'og:site_name': 'Watson Running',
    'og:locale': 'zh_CN',
    'og:title': title,
    'og:description': description,
    'og:url': canonical,
    'og:image': image,
    'og:image:alt': 'Watson Running',
    'twitter:card': 'summary',
    'twitter:title': title,
    'twitter:description': description,
    'twitter:image': image,
  };
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Person', '@id': root + '#watson', name: 'Watson', url: root },
      {
        '@type': 'WebSite',
        '@id': root + '#website',
        name: 'Watson Running',
        url: root,
        inLanguage: 'zh-CN',
        author: { '@id': root + '#watson' },
      },
      {
        '@type': 'CollectionPage',
        '@id': canonical + '#webpage',
        name: title,
        description,
        url: canonical,
        inLanguage: 'zh-CN',
        isPartOf: { '@id': root + '#website' },
        about: { '@id': root + '#watson' },
      },
    ],
  };
  return { title, meta, canonical, graph };
}
