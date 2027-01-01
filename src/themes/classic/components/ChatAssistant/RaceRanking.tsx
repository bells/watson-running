import { useState, type ReactNode } from 'react';
import type { ExtraProps } from 'react-markdown';
import styles from './style.module.css';

const reportRow =
  /^总榜第([一二三])名：([^，（）]{1,72})(（[^）]+）)?，(\d{1,2}:[0-5]\d:[0-5]\d)(?:（(净成绩|枪声成绩)）)? 〔([1-5])〕$/u;
const officialRow =
  /^第 ([123]) 名 (.{1,72}?) (\d{1,2}:[0-5]\d:[0-5]\d)(?: · (.+))?$/u;
const imageUrl =
  /^https:\/\/cdn\.xkb\.com\.cn\/webpic\/W\d{7}\/W\d{9}\/W\d{16,26}\.jpg$/;

function Photo({
  url,
  name,
  article,
}: {
  url: string;
  name: string;
  article: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <a
      href={article}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={'查看' + name + '的赛报原文'}
    >
      <img
        className={styles.racePhoto}
        src={url}
        alt={name + '的赛报照片'}
        width={70}
        height={82}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    </a>
  );
}

// Only enhance the server's cited podium rows. Other Markdown images stay disabled.
export function RaceRanking({
  node,
  children,
  articles,
  official,
}: ExtraProps & {
  children?: ReactNode;
  articles: ReadonlyMap<string, string>;
  official: boolean;
}) {
  const plain = <li>{children}</li>;
  const [text, image, ...rest] = node?.children ?? [];
  if (
    text?.type !== 'text' ||
    rest.length ||
    (image && (image.type !== 'element' || image.tagName !== 'img'))
  )
    return plain;
  const line = text.value.trim();
  const report = reportRow.exec(line);
  const verified = official && !image ? officialRow.exec(line) : null;
  if (!report && !verified) return plain;
  const rank = report ? '一二三'.indexOf(report[1]) + 1 : Number(verified?.[1]);
  const name = report?.[2] ?? verified?.[2] ?? '';
  const time = report?.[4] ?? verified?.[3];
  const details = report?.[3] ?? verified?.[4];
  const article = report && articles.get(report[6]);
  const url = image?.properties.src;
  return (
    <li className={styles.raceRow}>
      {article &&
        typeof url === 'string' &&
        imageUrl.test(url) &&
        image?.properties.alt === '赛报照片·' + name && (
          <Photo key={url} url={url} name={name} article={article} />
        )}
      <span className={styles.racePlace} data-place={rank}>
        {['冠军', '亚军', '季军'][rank - 1]}
      </span>
      <span className={styles.raceName}>
        {name}
        {details && <small>{details}</small>}
      </span>
      <span className={styles.raceTime}>
        {time}
        <small>
          {report?.[5]}
          {report && ' 〔' + report[6] + '〕'}
        </small>
      </span>
    </li>
  );
}

export function reportArticles(content: string) {
  const articles = new Map<string, string>();
  for (const match of content.matchAll(
    /〔([1-5])〕\[www\.xkb\.com\.cn\]\(<(https:\/\/www\.xkb\.com\.cn\/articleDetail\/\d{1,12})>\)/g
  )) {
    articles.set(match[1], match[2]);
  }
  return articles;
}
